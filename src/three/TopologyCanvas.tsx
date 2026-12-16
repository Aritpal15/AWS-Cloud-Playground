/**
 * The topology canvas: the live network diagram inside Cloud Labs.
 *
 * Renderer choice: **SVG, not canvas2d or a second WebGL context.**
 *
 *  1. The diagram is text that happens to be arranged in space. Labels must be
 *     selectable, translatable and crisp at any zoom; SVG gets that free, and
 *     canvas would need a second text-metrics pipeline and a redraw on every
 *     font load.
 *  2. It must be accessible. `<title>`/`<desc>`, plus a per-node `<g role=
 *     "button">` with a keyboard handler, are native here; on a canvas they
 *     would have to be faked with an overlay.
 *  3. It costs no GPU. The hero already owns the one WebGL context on the
 *     landing page — a second context for the labs would compete for memory on
 *     mobile and can be evicted, which is exactly how a diagram goes blank.
 *  4. The animation is a packet travelling along a path. SMIL's
 *     `<animateMotion path>` does that natively, off the main thread, with no
 *     rAF loop to cancel and no tween per edge.
 *
 * Accessibility: the SVG is `role="img"` with a `<title>` and a `<desc>` that
 * states the counts. The parent renders a synchronised list view; if `onSelect`
 * is supplied the nodes become focusable buttons so the diagram can be operated
 * with a keyboard directly, but nothing depends on that.
 */
import { useId, useMemo, type ReactElement } from 'react';

import { useReducedMotionState } from '@motion/useReducedMotionState';

import { layoutTopology, type LaidOutNode } from './topology-layout';
import type { TopologyGraph, TopologyPathState } from './topology-types';

export interface TopologyCanvasProps {
  /** Nodes and edges. See `topology-types.ts` for the contract. */
  graph: TopologyGraph;
  /** Required: the SVG's `<title>`. Name the diagram, e.g. `vpc-lab topology`. */
  title: string;
  /** Optional `<desc>`. When omitted a summary is generated from the graph. */
  description?: string;
  className?: string;
  /** viewBox width. Default 1000. */
  width?: number;
  /** viewBox height. Default 420. */
  height?: number;
  selectedId?: string | null;
  /** Makes each node a focusable button. Omit for a decorative diagram. */
  onSelect?: (id: string) => void;
  /** Traffic pulses. Always off under `prefers-reduced-motion: reduce`. */
  pulse?: boolean;
}

const STATE_COLOUR: Record<TopologyPathState, string> = {
  allowed: 'var(--color-allow-400)',
  denied: 'var(--color-deny-400)',
  degraded: 'var(--color-warn-400)',
  idle: 'var(--line-strong)',
};

const STATE_LABEL: Record<TopologyPathState, string> = {
  allowed: 'allowed',
  denied: 'denied',
  degraded: 'degraded',
  idle: 'no traffic',
};

const MONO = 'var(--font-mono)';

function summarise(graph: TopologyGraph): string {
  const counts = new Map<TopologyPathState, number>();
  for (const edge of graph.edges) counts.set(edge.state, (counts.get(edge.state) ?? 0) + 1);

  const parts: string[] = [`${graph.nodes.length} nodes, ${graph.edges.length} paths`];
  const described: string[] = [];
  for (const state of ['allowed', 'denied', 'degraded', 'idle'] as const) {
    const count = counts.get(state);
    if (count) described.push(`${count} ${STATE_LABEL[state]}`);
  }
  if (described.length > 0) parts.push(described.join(', '));
  return parts.join('. ') + '.';
}

/**
 * The node's drawn text.
 *
 * Not `aria-hidden`, and the interactive `<g>` above carries no `aria-label`:
 * the node's accessible name is its own visible text. An `aria-label` here read
 * "Internet, 198.51.100.7" while the drawn text concatenates to
 * "Internet198.51.100.7", which is exactly what axe's
 * `label-content-name-mismatch` reports — a screen reader that can see one and
 * name the other is being lied to twice.
 */
function NodeText({ node }: { node: LaidOutNode }): ReactElement {
  const left = node.x - node.width / 2 + 12;
  const hasDetail = node.detail !== null;
  return (
    <>
      <text
        x={left}
        y={hasDetail ? node.y - 3 : node.y + 4}
        fill="var(--text-primary)"
        fontFamily={MONO}
        fontSize={11.5}
        pointerEvents="none"
      >
        {node.label}
      </text>
      {hasDetail ? (
        <text
          x={left}
          y={node.y + 12}
          fill="var(--text-muted)"
          fontFamily={MONO}
          fontSize={10}
          pointerEvents="none"
        >
          {node.detail}
        </text>
      ) : null}
    </>
  );
}

export function TopologyCanvas({
  graph,
  title,
  description,
  className,
  width = 1000,
  height = 420,
  selectedId = null,
  onSelect,
  pulse = true,
}: TopologyCanvasProps): ReactElement {
  const reducedMotion = useReducedMotionState();
  const titleId = useId();
  const descId = useId();

  const layout = useMemo(
    () => layoutTopology(graph, { width, height }),
    [graph, width, height],
  );

  const interactive = typeof onSelect === 'function';
  const showPulse = pulse && !reducedMotion;
  const summary = description ?? `${summarise(graph)}${graph.note ? ` ${graph.note}` : ''}`;

  return (
    <svg
      className={className}
      /* Interactive nodes live inside this graphic, so it is a group rather than
         an image: an `img` role would promise that nothing inside is focusable,
         which is exactly what `nested-interactive` reported. */
      role={interactive ? 'group' : 'img'}
      aria-labelledby={`${titleId} ${descId}`}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      preserveAspectRatio="xMidYMid meet"
      focusable="false"
      data-topology="canvas"
      style={{ display: 'block', width: '100%', height: 'auto', overflow: 'visible' }}
    >
      <title id={titleId}>{title}</title>
      <desc id={descId}>{summary}</desc>

      <defs>
        {(['allowed', 'denied', 'degraded', 'idle'] as const).map((state) => (
          <marker
            key={state}
            id={`acp-topo-arrow-${state}`}
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" fill={STATE_COLOUR[state]} />
          </marker>
        ))}
      </defs>

      {/* Edges first: nodes sit on top of their own edges. */}
      <g aria-hidden="true">
        {layout.edges.map(({ edge, path, labelX, labelY }) => {
          const colour = STATE_COLOUR[edge.state];
          return (
            <g key={edge.id}>
              <path
                d={path}
                fill="none"
                stroke={colour}
                strokeWidth={1}
                strokeOpacity={edge.state === 'idle' ? 0.6 : 0.9}
                strokeDasharray={edge.state === 'denied' ? '3 4' : undefined}
                markerEnd={`url(#acp-topo-arrow-${edge.state})`}
                markerStart={
                  edge.bidirectional ? `url(#acp-topo-arrow-${edge.state})` : undefined
                }
                vectorEffect="non-scaling-stroke"
              />
              {edge.label ? (
                <text
                  x={labelX}
                  y={labelY}
                  textAnchor="middle"
                  fill="var(--text-muted)"
                  fontFamily={MONO}
                  fontSize={9.5}
                  letterSpacing="0.04em"
                >
                  {edge.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </g>

      {/* Traffic pulses. Removed entirely under reduced motion — not paused. */}
      {showPulse ? (
        <g aria-hidden="true">
          {layout.edges
            .filter(({ edge }) => edge.state !== 'idle')
            .map(({ edge, path }, index) => (
              <circle
                key={`pulse-${edge.id}`}
                r={2.2}
                fill={STATE_COLOUR[edge.state]}
                opacity={0.9}
                vectorEffect="non-scaling-stroke"
              >
                <animateMotion
                  dur={`${(2.6 + index * 0.22).toFixed(2)}s`}
                  begin={`${(index * 0.34).toFixed(2)}s`}
                  repeatCount="indefinite"
                  path={path}
                  calcMode="linear"
                />
              </circle>
            ))}
        </g>
      ) : null}

      {/* Nodes. */}
      <g>
        {layout.nodes.map((node) => {
          const selected = selectedId === node.node.id;
          const stateColour = node.node.state ? STATE_COLOUR[node.node.state] : null;
          const stroke = selected ? 'var(--color-signal-300)' : 'var(--line-strong)';
          const common = {
            fill: 'var(--surface-panel)',
            stroke,
            strokeWidth: selected ? 1.5 : 1,
            vectorEffect: 'non-scaling-stroke' as const,
          };

          const body = (
            <>
              <rect
                x={node.x - node.width / 2}
                y={node.y - node.height / 2}
                width={node.width}
                height={node.height}
                rx={6}
                {...common}
              />
              {stateColour ? (
                <circle cx={node.x + node.width / 2 - 12} cy={node.y - node.height / 2 + 12} r={2.6} fill={stateColour} />
              ) : null}
              <NodeText node={node} />
            </>
          );

          if (!interactive) {
            return <g key={node.node.id}>{body}</g>;
          }

          return (
            <g
              key={node.node.id}
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              onClick={() => onSelect(node.node.id)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                onSelect(node.node.id);
              }}
              style={{ cursor: 'pointer' }}
            >
              {body}
            </g>
          );
        })}
      </g>

      {/* Legend: colour is information, so it is named. */}
      <g aria-hidden="true" transform={`translate(8, ${layout.height - 14})`}>
        {(['allowed', 'denied', 'degraded'] as const).map((state, index) => (
          <g key={state} transform={`translate(${index * 104}, 0)`}>
            <line
              x1={0}
              y1={-4}
              x2={16}
              y2={-4}
              stroke={STATE_COLOUR[state]}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <text x={22} y={0} fill="var(--text-muted)" fontFamily={MONO} fontSize={9.5}>
              {STATE_LABEL[state]}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

export default TopologyCanvas;

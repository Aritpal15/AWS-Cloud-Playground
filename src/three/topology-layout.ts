/**
 * Pure layout for the topology canvas.
 *
 * Kept out of the component so it can be unit-tested without a browser, and so
 * the same positions can drive the synchronised list view the simulator panels
 * render next to the diagram (row order === column order === tab order).
 *
 * The layout is a layered orthographic one: `layer` is the column, `order` is
 * the row inside it. Nothing is simulated, nothing is randomised, and the same
 * graph always produces the same coordinates.
 */
import type { TopologyEdge, TopologyGraph, TopologyNode } from './topology-types';

export interface TopologyLayoutOptions {
  width?: number;
  height?: number;
  paddingX?: number;
  paddingY?: number;
  nodeWidth?: number;
  nodeHeight?: number;
  /** Corner radius for the orthogonal edge routing. */
  cornerRadius?: number;
}

export interface LaidOutNode {
  readonly node: TopologyNode;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Label, truncated to fit the box in a mono face. */
  readonly label: string;
  readonly detail: string | null;
}

export interface LaidOutEdge {
  readonly edge: TopologyEdge;
  readonly from: LaidOutNode;
  readonly to: LaidOutNode;
  readonly path: string;
  readonly labelX: number;
  readonly labelY: number;
}

export interface TopologyLayout {
  readonly nodes: readonly LaidOutNode[];
  readonly edges: readonly LaidOutEdge[];
  readonly width: number;
  readonly height: number;
}

const DEFAULTS = {
  width: 1000,
  height: 420,
  paddingX: 28,
  paddingY: 26,
  nodeWidth: 172,
  nodeHeight: 48,
  cornerRadius: 10,
} as const;

/** Character budget for a label in a 172px box of 11px mono. */
const MAX_LABEL_CHARS = 24;
const MAX_DETAIL_CHARS = 28;

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(1, max - 1))}…`;
}

/** Ascending layer index, one entry per distinct layer actually used. */
export function orderedLayers(graph: TopologyGraph): number[] {
  const layers = new Set<number>();
  for (const node of graph.nodes) layers.add(node.layer);
  return [...layers].sort((a, b) => a - b);
}

/**
 * Orthogonal route from `from` to `to`, rounded at its two corners.
 *
 * Forward edges (left → right) get an S-bend through the gutter between the two
 * columns. Backward edges (a rule pointing back at its source) get a single
 * cubic arc below the row so they never tangle with the forward paths.
 */
export function orthogonalPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cornerRadius: number = DEFAULTS.cornerRadius,
): string {
  if (Math.abs(y2 - y1) < 0.5) return `M ${x1} ${y1} L ${x2} ${y2}`;

  if (x2 <= x1) {
    const bow = Math.max(40, Math.abs(y2 - y1) * 0.6);
    return `M ${x1} ${y1} C ${x1 + bow} ${y1}, ${x2 - bow} ${y2}, ${x2} ${y2}`;
  }

  const midX = (x1 + x2) / 2;
  const radius = Math.max(
    0,
    Math.min(cornerRadius, Math.abs(midX - x1), Math.abs(x2 - midX), Math.abs(y2 - y1) / 2),
  );
  const sx = 1;
  const sy = y2 > y1 ? 1 : -1;

  return [
    `M ${x1} ${y1}`,
    `L ${midX - sx * radius} ${y1}`,
    `Q ${midX} ${y1} ${midX} ${y1 + sy * radius}`,
    `L ${midX} ${y2 - sy * radius}`,
    `Q ${midX} ${y2} ${midX + sx * radius} ${y2}`,
    `L ${x2} ${y2}`,
  ].join(' ');
}

export function layoutTopology(
  graph: TopologyGraph,
  options: TopologyLayoutOptions = {},
): TopologyLayout {
  const width = options.width ?? DEFAULTS.width;
  const height = options.height ?? DEFAULTS.height;
  const paddingX = options.paddingX ?? DEFAULTS.paddingX;
  const paddingY = options.paddingY ?? DEFAULTS.paddingY;
  const nodeWidth = options.nodeWidth ?? DEFAULTS.nodeWidth;
  const nodeHeight = options.nodeHeight ?? DEFAULTS.nodeHeight;
  const cornerRadius = options.cornerRadius ?? DEFAULTS.cornerRadius;

  const layers = orderedLayers(graph);
  const halfNode = nodeWidth / 2;
  // The first and last columns sit a half-node in from the viewBox edges. With
  // the centre placed at `paddingX`, half of a 172px box painted outside the
  // viewBox and the SVG clipped it — the first and last node of every VPC and
  // security-group diagram were cut in half on screen.
  const columnGap =
    layers.length > 1 ? (width - paddingX * 2 - nodeWidth) / (layers.length - 1) : 0;

  const nodes: LaidOutNode[] = [];
  const byId = new Map<string, LaidOutNode>();

  for (const layer of layers) {
    const column = graph.nodes
      .filter((node) => node.layer === layer)
      .sort((a, b) => {
        const orderA = a.order ?? 0;
        const orderB = b.order ?? 0;
        if (orderA !== orderB) return orderA - orderB;
        return a.id.localeCompare(b.id);
      });

    const columnIndex = layers.indexOf(layer);
    const x =
      layers.length === 1
        ? width / 2
        : paddingX + halfNode + columnIndex * columnGap;
    const rowHeight = column.length > 1 ? (height - paddingY * 2) / (column.length - 1) : 0;

    column.forEach((node, rowIndex) => {
      const y = column.length > 1 ? paddingY + rowIndex * rowHeight : height / 2;
      const laidOut: LaidOutNode = {
        node,
        x,
        y,
        width: nodeWidth,
        height: nodeHeight,
        label: truncate(node.label, MAX_LABEL_CHARS),
        detail: node.detail ? truncate(node.detail, MAX_DETAIL_CHARS) : null,
      };
      nodes.push(laidOut);
      byId.set(node.id, laidOut);
    });
  }

  const edges: LaidOutEdge[] = [];
  for (const edge of graph.edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    // A dangling edge is a programming error in the caller, not a reason to
    // render a line to nowhere: skip it and let the list view show the gap.
    if (!from || !to) continue;

    const path = orthogonalPath(
      from.x + from.width / 2,
      from.y,
      to.x - to.width / 2,
      to.y,
      cornerRadius,
    );

    edges.push({
      edge,
      from,
      to,
      path,
      labelX: (from.x + from.width / 2 + to.x - to.width / 2) / 2,
      labelY: (from.y + to.y) / 2 - 6,
    });
  }

  return { nodes, edges, width, height };
}

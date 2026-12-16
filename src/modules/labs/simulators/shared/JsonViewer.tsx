import { type ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface JsonViewerProps {
  /** Any JSON-shaped value. Circular references are reported, not thrown. */
  readonly value: unknown;
  readonly label?: string;
  /** How many levels start expanded. Defaults to 1. */
  readonly initialExpandedDepth?: number;
  /** Levels rendered as a one-line preview instead of a tree. Defaults to 4. */
  readonly maxDepth?: number;
  readonly className?: string;
}

interface NodeProps {
  readonly name: string;
  readonly value: unknown;
  readonly depth: number;
  readonly initialExpandedDepth: number;
  readonly maxDepth: number;
  readonly seen: readonly unknown[];
}

function preview(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length} item${value.length === 1 ? '' : 's'}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    return `{${keys.length} key${keys.length === 1 ? '' : 's'}}`;
  }
  return String(value);
}

function primitive(value: unknown): ReactNode {
  if (value === null) return <span className="acp-json__null">null</span>;
  if (value === undefined) return <span className="acp-json__null">undefined</span>;
  if (typeof value === 'string') return <span className="acp-json__string">{value}</span>;
  if (typeof value === 'number') return <span className="acp-json__number">{value}</span>;
  if (typeof value === 'boolean') {
    return <span className="acp-json__boolean">{value ? 'true' : 'false'}</span>;
  }
  if (typeof value === 'bigint') {
    return <span className="acp-json__number">{value.toString()}</span>;
  }
  // Functions and symbols have no JSON form; say so rather than printing
  // `[object Object]` and pretending that is the value.
  return <span className="acp-json__null">[unserialisable value]</span>;
}

function JsonNode({ name, value, depth, initialExpandedDepth, maxDepth, seen }: NodeProps): ReactNode {
  const isObject = typeof value === 'object' && value !== null;
  if (!isObject) {
    return (
      <div className="acp-json__entry">
        <span className="acp-json__key">{name}</span>
        {': '}
        {primitive(value)}
      </div>
    );
  }

  if (seen.includes(value)) {
    return (
      <div className="acp-json__entry">
        <span className="acp-json__key">{name}</span>
        {': '}
        <span className="acp-json__null">[circular reference]</span>
      </div>
    );
  }

  if (depth >= maxDepth) {
    return (
      <div className="acp-json__entry">
        <span className="acp-json__key">{name}</span>
        {': '}
        <span className="acp-json__preview">{preview(value)}</span>
      </div>
    );
  }

  const entries: readonly [string, unknown][] = Array.isArray(value)
    ? value.map((entry, index) => [String(index), entry] as [string, unknown])
    : Object.entries(value as Record<string, unknown>);

  const nextSeen = [...seen, value];

  return (
    <details className="acp-json__node" open={depth < initialExpandedDepth}>
      <summary className="acp-json__summary">
        <span className="acp-json__key">{name}</span>
        <span className="acp-json__preview"> {preview(value)}</span>
      </summary>
      <div className="acp-json__children">
        {entries.map(([key, entry]) => (
          <JsonNode
            key={key}
            name={key}
            value={entry}
            depth={depth + 1}
            initialExpandedDepth={initialExpandedDepth}
            maxDepth={maxDepth}
            seen={nextSeen}
          />
        ))}
      </div>
    </details>
  );
}

/**
 * A collapsible JSON tree.
 *
 * Used for the "view document" panels (a policy, a persisted state blob). It
 * walks the value itself rather than stringifying to HTML, so nothing in the
 * data can become markup, and it stops at `maxDepth` with a one-line preview
 * instead of printing a thousand-node object.
 */
export function JsonViewer({
  value,
  label,
  initialExpandedDepth = 1,
  maxDepth = 4,
  className,
}: JsonViewerProps) {
  return (
    <div className={cn('acp-json', className)}>
      {label ? <p className="acp-json__label">{label}</p> : null}
      <JsonNode
        name="document"
        value={value}
        depth={0}
        initialExpandedDepth={initialExpandedDepth}
        maxDepth={maxDepth}
        seen={[]}
      />
    </div>
  );
}

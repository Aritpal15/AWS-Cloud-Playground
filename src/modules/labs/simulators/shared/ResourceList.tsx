import type { ReactNode } from 'react';
import { StatusDot } from '@design';
import { cn } from '@lib/dom';
import { EmptyZone } from './EmptyZone';

export type ResourceStatus = 'ok' | 'warn' | 'error' | 'idle';

export interface ResourceListItem {
  /** Stable id passed back to `onSelect`. */
  readonly id: string;
  /** What the row says. Sentence case. */
  readonly name: string;
  /** Noun for the resource kind, used as the row's description. */
  readonly kind?: string;
  readonly status?: ResourceStatus;
  /** Word shown to assistive technology beside the status dot. */
  readonly statusLabel?: string;
  /** Mono secondary text: an ARN, a CIDR, an instance type. */
  readonly meta?: string;
  readonly icon?: ReactNode;
  /** Right-aligned row actions. Rendered outside the selection button. */
  readonly actions?: ReactNode;
  readonly disabled?: boolean;
}

export interface ResourceListProps {
  readonly items: readonly ResourceListItem[];
  readonly selectedId?: string | null;
  readonly onSelect: (id: string) => void;
  readonly emptyLabel?: string;
  readonly emptyHint?: string;
  readonly ariaLabel?: string;
  readonly className?: string;
}

const STATUS_TONE: Readonly<Record<ResourceStatus, 'neutral' | 'good' | 'warn' | 'deny'>> = {
  ok: 'good',
  warn: 'warn',
  error: 'deny',
  idle: 'neutral',
};

/**
 * Dense, selectable resource rail.
 *
 * One row is one `option` inside a `listbox`: the whole list is a single tab
 * stop, Up/Down move the selection, and Enter selects — the behaviour a
 * keyboard user expects from a navigation rail. Row actions live beside the
 * selection button rather than inside it, so clicking "Edit" never also changes
 * what is selected (and nesting a button inside a button is invalid HTML).
 *
 * The row wrapper is `role="presentation"` and is a `div`, not an `li`: a
 * `listbox` must not contain list items (the list semantics are gone the moment
 * the list is a listbox), and an `option` must be owned by the listbox. Both are
 * checked by `scripts/a11y-audit.mjs`, which reports the exact nodes if this
 * structure regresses.
 */
export function ResourceList({
  items,
  selectedId,
  onSelect,
  emptyLabel = 'Nothing here yet',
  emptyHint,
  ariaLabel = 'Resources',
  className,
}: ResourceListProps) {
  if (items.length === 0) {
    return <EmptyZone title={emptyLabel} description={emptyHint} />;
  }

  return (
    <div className={cn('acp-resource-list', className)} role="listbox" aria-label={ariaLabel}>
      {items.map((item) => {
        const selected = item.id === selectedId;
        return (
          <div
            key={item.id}
            /* `group` rather than `presentation`: a listbox may contain groups,
               an option may sit inside one, and the row's status dot and action
               buttons have somewhere legal to live. */
            role="group"
            className="acp-resource"
            data-selected={selected ? 'true' : undefined}
          >
            <button
              type="button"
              role="option"
              aria-selected={selected}
              disabled={item.disabled}
              className="acp-resource__main"
              onClick={() => onSelect(item.id)}
            >
              <span className="acp-resource__icon" aria-hidden="true">
                {item.icon}
              </span>
              <span className="acp-resource__name">{item.name}</span>
              {item.kind ? <span className="acp-visually-hidden"> {item.kind}</span> : null}
              {item.meta ? <span className="acp-resource__meta tnum">{item.meta}</span> : null}
              {/* The status dot belongs to the row's name, and it must live
                  inside the option: a listbox may only own options and groups,
                  and axe reports the dot itself as an illegal child when it sits
                  beside them. */}
              {item.status ? (
                <StatusDot
                  tone={STATUS_TONE[item.status]}
                  srLabel={item.statusLabel ?? item.status}
                />
              ) : null}
            </button>
            {item.actions ? <div className="acp-resource__actions">{item.actions}</div> : null}
          </div>
        );
      })}
    </div>
  );
}

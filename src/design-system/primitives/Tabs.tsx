import { useCallback, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@lib/dom';

export interface TabItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
  /** When every item provides content, panels render from the items. */
  readonly content?: ReactNode;
}

export interface TabsProps {
  readonly items: readonly TabItem[];
  readonly value: string;
  readonly onValueChange: (id: string) => void;
  /** Accessible name for the tab list, e.g. "Simulation report". */
  readonly label: string;
  /** Rendered as the active panel when the items carry no `content`. */
  readonly children?: ReactNode;
  readonly className?: string;
}

/**
 * Controlled tabs with roving tabindex.
 *
 * One tab stop for the whole strip: Left/Right move between tabs, Home/End jump
 * to the ends, and the newly selected tab takes focus. Selection follows focus,
 * which is the pattern that keeps a keyboard user from having to press an extra
 * key per tab. The keyboard handler lives on each tab rather than on the list,
 * because with roving tabindex the focused element is always a tab.
 */
export function Tabs({ items, value, onValueChange, label, children, className }: TabsProps) {
  const baseId = useId();
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const hasItemContent = items.some((item) => item.content !== undefined);
  const enabled = items.filter((item) => !item.disabled);

  const select = useCallback(
    (id: string) => {
      onValueChange(id);
      const node = tabRefs.current.get(id);
      node?.focus();
    },
    [onValueChange],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (enabled.length === 0) return;

    if (event.key === 'Home') {
      event.preventDefault();
      select(enabled[0].id);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      select(enabled[enabled.length - 1].id);
      return;
    }

    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;

    event.preventDefault();
    const index = enabled.findIndex((item) => item.id === value);
    const start = index === -1 ? 0 : index;
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const next = enabled[(start + direction + enabled.length) % enabled.length];
    select(next.id);
  };

  return (
    <div className={cn('acp-tabs', className)}>
      <div className="acp-tabs__list" role="tablist" aria-label={label}>
        {items.map((item) => {
          const selected = item.id === value;
          return (
            <button
              key={item.id}
              ref={(node) => {
                if (node) tabRefs.current.set(item.id, node);
                else tabRefs.current.delete(item.id);
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              className="acp-tabs__tab"
              onClick={() => onValueChange(item.id)}
              onKeyDown={onKeyDown}
            >
              {item.icon}
              {item.label}
            </button>
          );
        })}
      </div>

      {hasItemContent
        ? items.map((item) => (
            <div
              key={item.id}
              role="tabpanel"
              id={`${baseId}-panel-${item.id}`}
              aria-labelledby={`${baseId}-tab-${item.id}`}
              tabIndex={0}
              hidden={item.id !== value}
              className="acp-tabs__panel"
            >
              {item.content}
            </div>
          ))
        : (
            <div
              role="tabpanel"
              id={`${baseId}-panel-${value}`}
              aria-labelledby={`${baseId}-tab-${value}`}
              tabIndex={0}
              className="acp-tabs__panel"
            >
              {children}
            </div>
          )}
    </div>
  );
}

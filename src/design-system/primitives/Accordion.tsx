import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@lib/dom';

export interface AccordionItem {
  readonly id: string;
  readonly title: string;
  /** Quiet second line: a count, a resource name, a severity. */
  readonly meta?: string;
  readonly content: ReactNode;
}

export interface AccordionProps {
  readonly items: readonly AccordionItem[];
  /** Several panels open at once. Off by default: one explanation at a time. */
  readonly multiple?: boolean;
  readonly defaultOpen?: readonly string[];
  readonly className?: string;
}

/**
 * Disclosure list for reference material.
 *
 * Height is never animated (it forces layout on every frame); the chevron
 * rotates and the panel appears. `aria-expanded` + `aria-controls` are both set,
 * and the panel is a labelled region.
 */
export function Accordion({ items, multiple = false, defaultOpen = [], className }: AccordionProps) {
  const [open, setOpen] = useState<readonly string[]>(defaultOpen);

  const toggle = (id: string): void => {
    setOpen((current) => {
      if (current.includes(id)) return current.filter((entry) => entry !== id);
      return multiple ? [...current, id] : [id];
    });
  };

  return (
    <div className={cn('acp-accordion', className)}>
      {items.map((item) => {
        const expanded = open.includes(item.id);
        return (
          <div className="acp-accordion__item" key={item.id}>
            <h3>
              <button
                type="button"
                className="acp-accordion__trigger"
                aria-expanded={expanded}
                aria-controls={`acp-accordion-panel-${item.id}`}
                id={`acp-accordion-trigger-${item.id}`}
                onClick={() => toggle(item.id)}
              >
                <span className="acp-accordion__summary">
                  <span>{item.title}</span>
                  {item.meta ? <span className="acp-accordion__meta">{item.meta}</span> : null}
                </span>
                <span className="acp-accordion__icon" aria-hidden="true">
                  <ChevronDown />
                </span>
              </button>
            </h3>
            <div
              className="acp-accordion__panel"
              id={`acp-accordion-panel-${item.id}`}
              role="region"
              aria-labelledby={`acp-accordion-trigger-${item.id}`}
              hidden={!expanded}
            >
              {item.content}
            </div>
          </div>
        );
      })}
    </div>
  );
}

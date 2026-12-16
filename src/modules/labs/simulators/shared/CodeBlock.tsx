import { useCallback } from 'react';
import { Copy } from 'lucide-react';
import { Button, ScrollArea } from '@design';
import { announce, copyText } from '@lib/dom';

export interface CodeBlockProps {
  /** The exact text shown and copied. Rendered as a text node, never as HTML. */
  readonly code: string;
  /** Shown as the label when no `label` is given, e.g. `json`. */
  readonly language?: string;
  readonly label?: string;
  /** Any CSS length, or a pixel count. The body scrolls beyond it. */
  readonly maxHeight?: number | string;
  readonly wrap?: boolean;
  /** Called after a successful copy, alongside the inline confirmation. */
  readonly onCopy?: (code: string) => void;
  readonly className?: string;
}

/** `Policy document` → `copy policy document`. */
function lowerFirst(value: string): string {
  return value.length === 0 ? value : `${value[0]?.toLowerCase() ?? ''}${value.slice(1)}`;
}

/**
 * A read-only monospace block with a copy button.
 *
 * The code is a React text child, so a policy containing `<script>` shows the
 * characters and never becomes markup. Copying writes the exact string that was
 * passed in — no formatting, no wrapping — and confirms twice: a tick for the
 * eye and a live-region announcement for anyone who cannot see it.
 */
export function CodeBlock({
  code,
  language,
  label,
  maxHeight,
  wrap = false,
  onCopy,
  className,
}: CodeBlockProps) {
  const caption = label ?? language ?? 'Code';
  const maxHeightValue = typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight;

  const copy = useCallback(async (): Promise<void> => {
    const ok = await copyText(code);
    if (!ok) {
      announce('Could not copy to the clipboard', 'assertive');
      return;
    }
    announce(`${caption} copied to the clipboard`);
    onCopy?.(code);
  }, [caption, code, onCopy]);

  return (
    <figure className={className ? `acp-code ${className}` : 'acp-code'}>
      <div className="acp-code__head">
        <figcaption className="acp-code__label">{caption}</figcaption>
        <Button
          size="sm"
          variant="ghost"
          iconLeft={<Copy aria-hidden="true" />}
          aria-label={`Copy ${lowerFirst(caption)}`}
          onClick={() => {
            void copy();
          }}
        >
          Copy
        </Button>
      </div>
      <ScrollArea label={caption} maxHeight={maxHeightValue} axis="both">
        <pre className="acp-code__body" data-wrap={wrap ? 'true' : undefined}>
          {code}
        </pre>
      </ScrollArea>
    </figure>
  );
}

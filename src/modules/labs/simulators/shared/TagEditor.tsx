import { Trash2 } from 'lucide-react';
import { Button, IconButton, TextInput } from '@design';
import type { Tag } from '@lib/validation';
import { EmptyZone } from './EmptyZone';

export interface TagEditorProps {
  readonly tags: readonly Tag[];
  readonly onChange: (tags: Tag[]) => void;
  /** AWS allows 50 tags per resource by default. */
  readonly maxTags?: number;
  /** Group label; defaults to `Tags`. */
  readonly label?: string;
  readonly disabled?: boolean;
  readonly className?: string;
}

function duplicateKey(tags: readonly Tag[]): { key: string } | null {
  const seen = new Set<string>();
  for (const tag of tags) {
    const key = tag.key.trim();
    if (key.length === 0) continue;
    const normalised = key.toLowerCase();
    if (seen.has(normalised)) return { key };
    seen.add(normalised);
  }
  return null;
}

/**
 * Key/value tag editor.
 *
 * Tags are how AWS resources are billed, filtered and authorised, so the editor
 * enforces the two rules that matter: a tag must have a key to be usable, and
 * two tags on one resource cannot share a key (case-insensitively, which is how
 * the `aws:ResourceTag` condition matches them). Rows keep their position while
 * you type, so editing tag 3 never moves focus.
 */
export function TagEditor({
  tags,
  onChange,
  maxTags = 50,
  label = 'Tags',
  disabled = false,
  className,
}: TagEditorProps) {
  const duplicate = duplicateKey(tags);
  const atLimit = tags.length >= maxTags;

  const update = (index: number, patch: Partial<Tag>): void => {
    onChange(tags.map((tag, position) => (position === index ? { ...tag, ...patch } : tag)));
  };

  return (
    <div className={className}>
      <p className="acp-field__label">{label}</p>

      {tags.length === 0 ? (
        <EmptyZone title="No tags" description="Add a tag to label this resource for cost and access reports" />
      ) : (
        <div className="acp-tag-editor">
          {tags.map((tag, index) => (
            <div className="acp-tag-editor__row" key={`${index}-${tag.key}`}>
              <TextInput
                aria-label={`Tag ${index + 1} key`}
                value={tag.key}
                placeholder="Key"
                disabled={disabled}
                autoComplete="off"
                onChange={(event) => update(index, { key: event.currentTarget.value })}
              />
              <TextInput
                aria-label={`Tag ${index + 1} value`}
                value={tag.value}
                placeholder="Value"
                disabled={disabled}
                autoComplete="off"
                onChange={(event) => update(index, { value: event.currentTarget.value })}
              />
              <IconButton
                label={`Remove tag ${index + 1}`}
                icon={<Trash2 aria-hidden="true" />}
                size="sm"
                disabled={disabled}
                onClick={() => onChange(tags.filter((_, position) => position !== index))}
              />
            </div>
          ))}
        </div>
      )}

      {duplicate ? (
        <p className="acp-field__error" role="alert">
          {`Tags need unique keys; "${duplicate.key}" is used twice`}
        </p>
      ) : null}

      <div className="acp-tag-editor__actions">
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled || atLimit}
          onClick={() => onChange([...tags, { key: '', value: '' }])}
        >
          Add tag
        </Button>
        {atLimit ? <span className="acp-field__hint">{`The limit is ${maxTags} tags`}</span> : null}
      </div>
    </div>
  );
}

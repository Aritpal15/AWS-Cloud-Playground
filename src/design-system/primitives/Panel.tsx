import type { ElementType, HTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@lib/dom';

export type PanelTone = 'panel' | 'raised' | 'sunken' | 'flat' | 'plain';
export type PanelPadding = 'none' | 'sm' | 'md' | 'lg' | 'xl';
export type PanelRadius = 'md' | 'lg' | 'xl' | '2xl';

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  readonly as?: ElementType;
  readonly tone?: PanelTone;
  readonly padding?: PanelPadding;
  readonly radius?: PanelRadius;
  /**
   * Adds the one permitted shadow. Only for surfaces that genuinely float over
   * other content: a detached inspector, a floating lab window.
   */
  readonly floating?: boolean;
  readonly ref?: Ref<HTMLElement>;
  readonly children?: ReactNode;
}

/**
 * The one container in the system.
 *
 * Depth comes from surface steps and a hairline, never from a shadow. Nesting
 * rule: an inner panel's radius is the outer radius minus the padding between
 * them, and never below 4px, so a `radius="2xl"` panel with `padding="md"`
 * holds `radius="md"` children.
 */
export function Panel({
  as: Tag = 'div',
  tone = 'panel',
  padding = 'md',
  radius = 'xl',
  floating = false,
  className,
  children,
  ...rest
}: PanelProps) {
  return (
    <Tag
      {...rest}
      className={cn('acp-panel', className)}
      data-tone={tone}
      data-padding={padding}
      data-radius={radius}
      data-floating={floating ? '' : undefined}
    >
      {children}
    </Tag>
  );
}

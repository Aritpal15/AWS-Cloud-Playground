/**
 * AWS Cloud Playground — the public design system surface.
 *
 * Colour, space, type and motion live in `tokens.css`. Everything else in the
 * application imports components from here and nowhere else:
 *
 *   import { Button, Panel, StatusDot } from '@design';
 *
 * `primitives.css` is imported for its side effect so that a tree-shaken import
 * of one primitive still carries the component layer it is styled by.
 */
import './primitives/primitives.css';

export * from './primitives';
export * from './skeletons';

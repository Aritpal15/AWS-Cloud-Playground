/**
 * Ambient declaration for the component-layer stylesheet.
 *
 * `tokens.css` owns colour, space, type and motion; `primitives/primitives.css`
 * only turns those tokens into component classes. Importing it from this barrel
 * is what makes `import { Button } from '@design'` also bring the styles, so a
 * consumer cannot end up with an unstyled shadow of the system.
 *
 * The pattern is deliberately more specific than Vite's `*.css` declaration, so
 * the two never collide if `src/vite-env.d.ts` later references `vite/client`.
 */
declare module '*primitives/primitives.css' {
  const stylesheet: string;
  export default stylesheet;
}

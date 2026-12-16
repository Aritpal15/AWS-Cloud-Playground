/**
 * Ambient declaration for the atmosphere stylesheet, more specific than
 * Vite's `*.css` declaration so the two never collide.
 */
declare module '*atmosphere/atmosphere.css' {
  const stylesheet: string;
  export default stylesheet;
}

/**
 * Atmosphere layers — the non-WebGL half of the cloud world.
 *
 * Import this barrel and the atmosphere stylesheets come with it, so a section
 * that only imports `AltitudeStrip` is still styled. `identity.css` carries the
 * shared page backdrop and the scroll entrance; `useScrollReveal` is the hook
 * that arms it.
 */
import './atmosphere.css';
import './identity.css';

export { AltitudeStrip, type AltitudeStripProps } from './AltitudeStrip';
export { GrainLayer, type GrainLayerProps } from './GrainLayer';
export { PageAtmosphere, type PageAtmosphereProps } from './PageAtmosphere';
export { Scrim, type ScrimDirection, type ScrimProps, type ScrimStrength } from './Scrim';
export { StrataLayer, type StrataBand, type StrataLayerProps } from './StrataLayer';
export { useScrollReveal, type ScrollRevealOptions } from './useScrollReveal';
export { Vignette, type VignetteProps } from './Vignette';

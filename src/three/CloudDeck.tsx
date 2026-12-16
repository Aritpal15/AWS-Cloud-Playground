/**
 * The hero: a stratified cloud deck with one shaft of light through it.
 *
 * This is the single richly-rendered object on the landing screen, and it is
 * also the only component in the product allowed to hold a WebGL context.
 *
 * Lifecycle, in order:
 *  1. nothing is decided until after mount (never during SSR or first paint);
 *  2. `resolveCloudDeckMode()` picks `live` or `poster`. No WebGL, or reduced
 *     motion, means the static poster — a finished image, not an empty box;
 *  3. the renderer is created only when the container has actually intersected
 *     the viewport, so the scene costs nothing until it can be seen;
 *  4. the loop runs only while the canvas is in view **and** the document is
 *     visible, and is cancelled (not merely paused) when either changes;
 *  5. unmount disposes geometry, material and renderer, forces the context to
 *     be lost, disconnects the observers, cancels the frame and removes the
 *     canvas element.
 *
 * Scroll reactivity is internal: `progressRef` (optional, owned by the hero) or
 * the document scroll position, plus Lenis velocity when the shell has it.
 */
import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import * as THREE from 'three';

import { isWebGLAvailable } from '@lib/dom';
import { isReducedMotion, subscribeReducedMotion } from '@motion/reducedMotion';
import { DURATION_MS, STORM_EASE_CSS } from '@motion/tokens';
import { useInView } from '@motion/useInView';
import { getSmoothScroll } from '@motion/useSmoothScroll';

import {
  capDevicePixelRatio,
  resolveCloudDeckMode,
  type CloudDeckMode,
} from './capabilities';
import {
  advanceCloudTime,
  applyCloudScroll,
  createCloudMaterial,
  disposeCloudMaterial,
  setCloudDensity,
  setCloudResolution,
  type CloudMaterial,
} from './cloud-material';
import { CloudDeckPoster } from './fallback';
import { readStormPalette, STORM_PALETTE_HEX } from './palette';

export interface CloudDeckProps {
  /** Sizing from the hero. The deck fills its container. */
  className?: string;
  /** Cloud coverage, 0–1. Below 0.3 the shelf breaks apart. Default 0.55. */
  intensity?: number;
  /**
   * Optional scroll progress owned by the hero (0 at section start, 1 at end).
   * When omitted the deck reads the document scroll itself.
   */
  progressRef?: RefObject<number>;
  /** Let the page background show through instead of clearing to slate. */
  alpha?: boolean;
  /** Accessible name. Omit when adjacent copy already describes the scene. */
  label?: string;
}

interface CloudScene {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  geometry: THREE.PlaneGeometry;
  material: CloudMaterial;
  mesh: THREE.Mesh;
  resizeObserver: ResizeObserver | null;
  /** Cached scrollable range, refreshed on resize: no layout read per frame. */
  scrollRange: number;
}

const DEFAULT_INTENSITY = 0.55;

/** Page scroll as 0–1, against a cached range so a frame never forces layout. */
function documentProgress(scrollRange: number): number {
  if (typeof window === 'undefined' || scrollRange <= 0) return 0;
  return Math.min(1, Math.max(0, window.scrollY / scrollRange));
}

function createScene(container: HTMLElement, options: { alpha: boolean; intensity: number }): CloudScene | null {
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: options.alpha,
      premultipliedAlpha: false,
      // The poster sits underneath, so a transparent clear is safe and keeps the
      // first frame from flashing the clear colour.
      stencil: false,
      depth: false,
    });
  } catch {
    // A blocked or exhausted GPU is a fallback case, not an error case.
    return null;
  }
  if (!renderer) return null;

  const canvas = renderer.domElement;
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.opacity = '0';
  canvas.style.transition = `opacity ${DURATION_MS.scene}ms ${STORM_EASE_CSS}`;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.cloudDeck = 'canvas';

  renderer.setClearColor(
    options.alpha ? 0x000000 : new THREE.Color(STORM_PALETTE_HEX.deep),
    options.alpha ? 0 : 1,
  );
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = createCloudMaterial(readStormPalette(container), {
    density: options.intensity,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const cloudScene: CloudScene = {
    canvas,
    renderer,
    scene,
    camera,
    geometry,
    material,
    mesh,
    resizeObserver: null,
    scrollRange: 0,
  };

  const resize = (): void => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const ratio = capDevicePixelRatio(window.devicePixelRatio, width, height);
    renderer?.setPixelRatio(ratio);
    renderer?.setSize(width, height, false);
    setCloudResolution(material, width * ratio, height * ratio);
    // Measured here, not per frame: reading scrollHeight in the render loop
    // would risk forcing layout on every tick.
    cloudScene.scrollRange = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    );
  };
  resize();

  const resizeObserver =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize());
  resizeObserver?.observe(container);
  cloudScene.resizeObserver = resizeObserver;

  return cloudScene;
}

function disposeScene(container: HTMLElement, scene: CloudScene): void {
  scene.resizeObserver?.disconnect();
  scene.scene.remove(scene.mesh);
  scene.geometry.dispose();
  disposeCloudMaterial(scene.material);
  scene.renderer.dispose();
  // Release the actual GPU context: a route change must not leave one behind.
  scene.renderer.forceContextLoss();
  if (scene.canvas.parentNode === container) container.removeChild(scene.canvas);
}

export function CloudDeck({
  className,
  intensity = DEFAULT_INTENSITY,
  progressRef,
  alpha = false,
  label,
}: CloudDeckProps): ReactElement {
  const { ref: containerRef, inView } = useInView<HTMLDivElement>({ rootMargin: '200px' });

  const [mode, setMode] = useState<CloudDeckMode | null>(null);
  const [hasBeenVisible, setHasBeenVisible] = useState(false);

  const sceneRef = useRef<CloudScene | null>(null);
  const rafRef = useRef(0);
  const lastFrameRef = useRef(0);
  const inViewRef = useRef(false);
  const hiddenRef = useRef(false);
  const startLoopRef = useRef<() => void>(() => undefined);
  const stopLoopRef = useRef<() => void>(() => undefined);
  const intensityRef = useRef(intensity);

  // 0. Latest-value refs are assigned in effects, never during render.
  useEffect(() => {
    intensityRef.current = intensity;
  }, [intensity]);

  // 1. Decide what to render. Re-runs when the OS motion preference flips.
  useEffect(() => {
    const decide = (): void => {
      setMode(
        resolveCloudDeckMode({
          webgl: isWebGLAvailable(),
          reducedMotion: isReducedMotion(),
        }),
      );
    };
    decide();
    return subscribeReducedMotion(decide);
  }, []);

  // 2. Remember that the deck has been seen: the scene is created once, then
  //    paused and resumed, never rebuilt on every scroll pass.
  //
  //    The latch is state because the build effect below must re-run exactly once
  //    when it flips. Setting it here is a deliberate one-shot: it happens after
  //    the first intersection, never in a loop, and the scene is not rebuilt when
  //    `inView` later flips back to false (the build effect does not depend on it).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot latch, not a render cascade
    if (inView) setHasBeenVisible(true);
    inViewRef.current = inView;
  }, [inView]);

  // 3. Build and tear down the WebGL scene.
  useEffect(() => {
    if (mode !== 'live' || !hasBeenVisible) return;
    const container = containerRef.current;
    if (!container) return;

    const scene = createScene(container, { alpha, intensity: intensityRef.current });
    if (!scene) {
      // Context creation failed at runtime (driver reset, GPU process gone).
      setMode('poster');
      return;
    }
    sceneRef.current = scene;
    lastFrameRef.current = 0;

    const tick = (time: number): void => {
      const active = sceneRef.current;
      if (!active) return;

      const previous = lastFrameRef.current;
      lastFrameRef.current = time;
      const delta = previous === 0 ? 1 / 60 : (time - previous) / 1000;

      advanceCloudTime(active.material, delta);

      const progress = progressRef?.current ?? documentProgress(active.scrollRange);
      const velocity = (getSmoothScroll()?.velocity ?? 0) / 60;
      applyCloudScroll(active.material, progress, velocity);

      active.renderer.render(active.scene, active.camera);

      if (active.canvas.style.opacity !== '1') active.canvas.style.opacity = '1';
      rafRef.current = window.requestAnimationFrame(tick);
    };

    startLoopRef.current = () => {
      // Guard: never two loops.
      if (rafRef.current !== 0) return;
      if (!sceneRef.current) return;
      lastFrameRef.current = 0;
      rafRef.current = window.requestAnimationFrame(tick);
    };

    stopLoopRef.current = () => {
      if (rafRef.current === 0) return;
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };

    startLoopRef.current();

    return () => {
      stopLoopRef.current();
      startLoopRef.current = () => undefined;
      stopLoopRef.current = () => undefined;
      sceneRef.current = null;
      disposeScene(container, scene);
    };
    // `intensity` intentionally not a dependency: it writes a uniform below.
  }, [mode, hasBeenVisible, alpha, progressRef, containerRef]);

  // 4. Pause while the tab is hidden.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = (): void => {
      hiddenRef.current = document.hidden;
      if (document.hidden) stopLoopRef.current();
      else startLoopRef.current();
    };
    onVisibilityChange();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // 5. Pause while the canvas is out of view.
  useEffect(() => {
    if (inView) startLoopRef.current();
    else stopLoopRef.current();
  }, [inView]);

  // 6. Live intensity changes write a uniform; the scene is never rebuilt.
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene) setCloudDensity(scene.material, intensity);
  }, [intensity]);

  const decorative = !label;

  return (
    <div
      ref={containerRef}
      className={className}
      data-cloud-deck={mode ?? 'pending'}
      {...(decorative ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': label })}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        backgroundColor: alpha ? 'transparent' : STORM_PALETTE_HEX.deep,
        // The canvas fades in over the poster; the poster fades out underneath.
        pointerEvents: 'none',
      }}
    >
      <CloudDeckPoster />
    </div>
  );
}

export default CloudDeck;

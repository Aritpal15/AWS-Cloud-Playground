/**
 * Design-review harness for the hero shader.
 *
 * This is not part of the application and is never imported by it: it exists so
 * a human with a browser can look at the real GLSL (rather than the CPU port in
 * `cloud-frame.py`) and tune `progress`, `density` and the drift by eye.
 *
 *   npx vite
 *   http://localhost:4321/src/three/preview/cloud-preview.html
 *
 * Same lifecycle rules as `CloudDeck` — one renderer, one RAF, dpr capped,
 * everything disposed on `pagehide` — because a preview that leaks a context
 * tells you nothing about the component that does not.
 */
import * as THREE from 'three';

import { capDevicePixelRatio } from '../capabilities';
import {
  advanceCloudTime,
  applyCloudScroll,
  createCloudMaterial,
  disposeCloudMaterial,
  setCloudResolution,
} from '../cloud-material';
import { readStormPalette } from '../palette';
import { rgbToThreeColor } from '../to-three-color';

const params = new URLSearchParams(window.location.search);
const hud = document.getElementById('hud');

let progress = Number(params.get('progress') ?? '0.22');
let density = Number(params.get('density') ?? '0.55');
let drifting = params.get('still') !== '1';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
const palette = readStormPalette(document.body);
renderer.setClearColor(rgbToThreeColor(palette.deep), 1);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const geometry = new THREE.PlaneGeometry(2, 2);
const material = createCloudMaterial(palette, { density });
const mesh = new THREE.Mesh(geometry, material);
mesh.frustumCulled = false;
scene.add(mesh);

function resize(): void {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const ratio = capDevicePixelRatio(window.devicePixelRatio, width, height);
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  setCloudResolution(material, width * ratio, height * ratio);
}

resize();
window.addEventListener('resize', resize);

let raf = 0;
let previous = 0;

function tick(time: number): void {
  const delta = previous === 0 ? 1 / 60 : (time - previous) / 1000;
  previous = time;
  if (drifting) advanceCloudTime(material, delta);
  applyCloudScroll(material, progress, 0);
  renderer.render(scene, camera);
  if (hud) {
    hud.textContent = [
      `progress ${progress.toFixed(2)}   density ${density.toFixed(2)}   drift ${drifting ? 'on' : 'off'}`,
      `dpr ${renderer.getPixelRatio().toFixed(2)}   ${renderer.info.render.calls} draw call(s)   ${renderer.info.render.triangles} tris`,
      '←/→ progress   ↑/↓ density   f drift',
    ].join('\n');
  }
  raf = window.requestAnimationFrame(tick);
}
raf = window.requestAnimationFrame(tick);

window.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft') progress = Math.max(0, progress - 0.05);
  if (event.key === 'ArrowRight') progress = Math.min(1, progress + 0.05);
  if (event.key === 'ArrowUp') density = Math.min(1, density + 0.05);
  if (event.key === 'ArrowDown') density = Math.max(0, density - 0.05);
  if (event.key === 'f') drifting = !drifting;
});

window.addEventListener('pagehide', () => {
  window.cancelAnimationFrame(raf);
  scene.remove(mesh);
  geometry.dispose();
  disposeCloudMaterial(material);
  renderer.dispose();
  renderer.forceContextLoss();
});


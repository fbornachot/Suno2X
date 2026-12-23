import * as THREE from 'three';
import { BAND_COUNT, type Analysis } from '../analysis';
import { samplePalette, scoreColors } from './colors.js';
import { scoreFlow } from './flow.js';
import { findImpacts } from './impacts.js';
import { createImmersive } from './immersive.js';
import { createResonance } from './resonance.js';
import type { AmbienceSettings } from './settings';

const tracks = new WeakMap<Analysis, {
  impacts: ReturnType<typeof findImpacts>;
  colors: ReturnType<typeof scoreColors>;
  flow: ReturnType<typeof scoreFlow>;
}>();

function analyseAmbience(analysis: Analysis) {
  let track = tracks.get(analysis);
  if (!track) {
    track = { impacts: findImpacts(analysis), colors: scoreColors(analysis), flow: scoreFlow(analysis) };
    tracks.set(analysis, track);
  }
  return track;
}

function readAudio(analysis: Analysis | null, time: number, gain: number, target: THREE.Vector4) {
  if (!analysis) {
    target.set(0, 0, 0, 0);
    return 0;
  }
  const f = Math.max(0, Math.min(time * analysis.fps, analysis.frameCount - 1));
  const i = Math.floor(f);
  const j = Math.min(i + 1, analysis.frameCount - 1);
  const mix = (a: number, b: number) => a + (b - a) * (f - i);
  const avg = (from: number, to: number) => {
    let energy = 0;
    for (let b = from; b < to; b++) energy += mix(analysis.bands[i * BAND_COUNT + b], analysis.bands[j * BAND_COUNT + b]);
    return energy * gain / (to - from);
  };
  const level = mix(analysis.levelL[i] + analysis.levelR[i], analysis.levelL[j] + analysis.levelR[j]) * .5 * gain;
  target.set(avg(0, 20), avg(20, 42), avg(42, BAND_COUNT), level);
  return gain * mix(analysis.onset[i], analysis.onset[j]);
}

function randomSequence() {
  let state = 873234;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function makeAbstractCover() {
  const cover = document.createElement('canvas');
  cover.width = cover.height = 896;
  const ctx = cover.getContext('2d')!;
  const random = randomSequence();
  ctx.fillStyle = '#090d24';
  ctx.fillRect(0, 0, cover.width, cover.height);
  ctx.globalCompositeOperation = 'screen';
  for (const [x, y, color] of [[190, 160, '#5e36cf'], [640, 630, '#0f5680'], [735, 245, '#0f422f']] as const) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 530);
    glow.addColorStop(0, color);
    glow.addColorStop(1, '#000000');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, cover.width, cover.height);
  }
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = `rgba(201,222,255,${.03 + random() * .28})`;
    const size = .6 + random() ** 3 * 2.8;
    ctx.fillRect(random() * cover.width, random() * cover.height, size, size);
  }
  return cover;
}

export function createAmbience() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  if (!gl) throw new Error('Les ambiances musicales nécessitent WebGL 2.');
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: false, preserveDrawingBuffer: true });
  let shaderError = false;
  renderer.debug.onShaderError = () => { shaderError = true; };
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  camera.position.z = 1;

  // Keep the generator and texture identical to the validated Visual Lab.
  const random = randomSequence();
  const noise = new THREE.Data3DTexture(Uint8Array.from({ length: 64 ** 3 }, () => random() * 256), 64, 64, 64);
  noise.format = THREE.RedFormat;
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;

  const uniforms = {
    resolution: { value: new THREE.Vector2() }, time: { value: 0 },
    audio: { value: new THREE.Vector4() }, hit: { value: 0 }, seed: { value: 0 },
    noiseMap: { value: noise }, colorA: { value: new THREE.Color() },
    colorB: { value: new THREE.Color() }, colorC: { value: new THREE.Color() },
  };
  const fullscreen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  }));
  let photoScene: ReturnType<typeof createResonance> | undefined;
  let immersiveScene: ReturnType<typeof createImmersive> | undefined;
  let abstractCover: HTMLCanvasElement | undefined;
  let previousImage: ImageBitmap | null = null;
  let coverCanvas: HTMLCanvasElement | null = null;

  function frame(settings: AmbienceSettings, analysis: Analysis | null, time: number,
                 width: number, height: number, image: ImageBitmap | null) {
    if (gl!.isContextLost()) throw new Error('Le contexte WebGL a été interrompu. Réessaie ou choisis un fond image ou vidéo.');
    if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
    const track = analysis ? analyseAmbience(analysis) : undefined;
    uniforms.resolution.value.set(width, height);
    uniforms.time.value = time;
    uniforms.seed.value = settings.variation;
    uniforms.hit.value = readAudio(analysis, time, settings.gain, uniforms.audio.value);
    const { colors } = samplePalette(settings.colorMode, time, settings.palette, track?.colors);
    uniforms.colorA.value.copy(colors[0]);
    uniforms.colorB.value.copy(colors[1]);
    uniforms.colorC.value.copy(colors[2]);

    if (settings.scene === 'resonance') {
      // Lab used 7600 random positions before allocating the droplets.
      if (!photoScene) {
        for (let i = 0; i < 7600 * 3; i++) random();
        photoScene = createResonance(uniforms, random);
      }
      if (previousImage !== image) {
        previousImage = image;
        coverCanvas = null;
        if (image) {
          coverCanvas = document.createElement('canvas');
          coverCanvas.width = image.width;
          coverCanvas.height = image.height;
          coverCanvas.getContext('2d')!.drawImage(image, 0, 0);
        }
      }
      const focus = image ? settings.focus : { x: .5, y: .5 };
      renderer.render(photoScene.frame({
        image: coverCanvas ?? (abstractCover ??= makeAbstractCover()), focus, profile: settings.profile,
        protection: image ? settings.protection : 0, impacts: track?.impacts ?? [],
        gain: settings.gain, settings,
      }), camera);
    } else {
      immersiveScene ??= createImmersive(uniforms, fullscreen, randomSequence());
      renderer.render(immersiveScene.frame({
        ...settings, mode: settings.scene, score: track?.flow, impacts: track?.impacts ?? [],
      }), camera);
    }
    if (shaderError || gl!.isContextLost()) throw new Error('Le rendu de l’ambiance a été interrompu par le GPU.');
    return canvas;
  }

  return {
    frame,
    dispose() {
      photoScene?.dispose();
      immersiveScene?.dispose();
      fullscreen.geometry.dispose();
      fullscreen.material.dispose();
      noise.dispose();
      renderer.dispose();
      if (!gl.isContextLost()) renderer.forceContextLoss();
    },
  };
}

export type AmbienceRenderer = ReturnType<typeof createAmbience>;


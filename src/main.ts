import '@fontsource-variable/inter';
import '@fontsource-variable/outfit';
import './style.css';
import './studio.css';
import { DEFAULT_STUDIO, hookCues, readStudio } from './hook';
import { setupStudio } from './studio';
import { setupAmbienceControls } from './visuals/controls';
import type { AmbienceRenderer } from './visuals/engine';

import { ALL_FORMATS, BlobSource, Input, type MetadataTags } from 'mediabunny';
import { alignLines, guessLanguage, wordsToLines, type AsrWord } from './align';
import { MODEL_BASE, MODEL_TINY_EN } from './models';
import { analyzeAudio, FPS, type Analysis } from './analysis';
import { createBackgroundReader, inspectBackgroundVideo, loopTimestamp, type BackgroundVideo } from './background-video';
import { alignmentTargets, mergeAlignment, setTiming, shiftTiming, type TimingScope } from './timing';
import { FORMATS, X_FREE_MAX, estimateMb, exportVideo, type ExportJob, type Weight } from './exporter';
import { formatTime, isLrc, makeLine, parseLyrics, parseTime, toLrc, toTimed, type LyricLine, type TimedLine } from './lyrics';
import { FONT_DISPLAY, FONT_UI, drawFrame, extractAccent, makeBlurred, type RenderState, type VizStyle } from './renderer';

// ------------------------------------------------------------------ DOM
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const audioEl = $<HTMLAudioElement>('audio');
const canvas = $<HTMLCanvasElement>('preview-canvas');
const ctx = canvas.getContext('2d')!;
const stage = $('preview-stage');

// ------------------------------------------------------------------ État
const PALETTES: { id: string; a: string; b: string }[] = [
  { id: 'neon', a: '#7c5cff', b: '#00e0ff' },
  { id: 'sunset', a: '#ff5e62', b: '#ffc371' },
  { id: 'aqua', a: '#00f5a0', b: '#00d9f5' },
  { id: 'rose', a: '#ff4d9d', b: '#a855f7' },
  { id: 'gold', a: '#f7b733', b: '#fc4a1a' },
  { id: 'mono', a: '#ffffff', b: '#a1a1b5' },
];

const TAP_LATENCY = 0.12; // compensation du temps de réaction humain (s)

const S = {
  audioBuffer: null as AudioBuffer | null,
  analysis: null as Analysis | null,
  audioKey: '',
  image: null as ImageBitmap | null,
  video: null as BackgroundVideo | null,
  videoSpeed: 1,
  /** true si le fond vient de la pochette intégrée au MP3 (remplaçable) */
  imageFromCover: false,
  blurred: null as HTMLCanvasElement | null,
  blur: 0,
  dim: 0.15,
  kenBurns: true,
  pulse: true,
  viz: 'bars' as VizStyle,
  palette: 'neon',
  colorA: '#7c5cff',
  colorB: '#00e0ff',
  title: '',
  artist: '',
  showTitle: true,
  showProgress: true,
  karaoke: false,
  instrumental: false,
  lines: [] as LyricLine[],
  timed: [] as TimedLine[],
  formatId: '4x5',
  clipStart: 0,
  clipEnd: 0,
  premium: false,
  weight: 'balanced' as Weight,
  tapIndex: -1,
  exporting: false,
  studio: { ...DEFAULT_STUDIO },
  cues: [] as number[],
};

let dirty = true;
const invalidate = () => (dirty = true);
const ambience = setupAmbienceControls(canvas, onAmbienceChange);
let previewAmbience: AmbienceRenderer | undefined;
let ambienceRequest: Promise<void> | undefined;
let ambienceError = false;

function releaseAmbience() {
  previewAmbience?.dispose();
  previewAmbience = undefined;
}

function ambienceStatus(message = '', failed = false) {
  const status = $('ambience-status');
  status.textContent = message;
  status.hidden = !message;
  status.classList.toggle('error_text', failed);
}

function prepareAmbience() {
  if (previewAmbience || ambienceRequest || ambienceError || S.exporting || !ambience.active()) return;
  ambienceStatus('Chargement du rendu…');
  ambienceRequest = import('./visuals/engine').then(({ createAmbience }) => {
    if (ambience.active() && !S.exporting) {
      previewAmbience = createAmbience();
      ambienceStatus();
    }
  }).catch((error: unknown) => {
    if (ambience.active()) {
      ambienceError = true;
      ambienceStatus(error instanceof Error ? error.message : 'Ambiance indisponible sur ce navigateur.', true);
    }
  }).finally(() => {
    ambienceRequest = undefined;
    invalidate();
  });
}

function onAmbienceChange() {
  if (ambience.active()) {
    if (previewReader) resetVideoPreview();
    ambienceError = false;
    prepareAmbience();
  } else {
    releaseAmbience();
    ambienceStatus();
  }
  refreshVisual();
  studioUi?.markChanged();
  invalidate();
}

$('suggest-ambience').addEventListener('click', () => ambience.recommend(!!S.image));

// ------------------------------------------------------------------ Préférences (localStorage, best effort)
const PREF_KEY = 'suno2x:prefs';
const PREF_FIELDS = ['blur', 'dim', 'kenBurns', 'pulse', 'viz', 'palette', 'colorA', 'colorB', 'artist', 'showTitle', 'showProgress', 'karaoke', 'formatId', 'premium', 'weight'] as const;

function savePrefs() {
  try {
    const o: Record<string, unknown> = {};
    for (const k of PREF_FIELDS) o[k] = S[k];
    localStorage.setItem(PREF_KEY, JSON.stringify(o));
  } catch { /* stockage indisponible */ }
}
function loadPrefs() {
  try {
    const o = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    for (const k of PREF_FIELDS) if (k in o && typeof o[k] === typeof S[k]) (S as Record<string, unknown>)[k] = o[k];
  } catch { /* ignore */ }
}
function saveLyrics() {
  if (!S.audioKey) return;
  try {
    localStorage.setItem(`suno2x:lyrics:${S.audioKey}`, JSON.stringify({
      instrumental: S.instrumental,
      lines: S.lines.map((l) => [l.text, l.start, l.uncertain]),
    }));
  } catch { /* ignore */ }
}
function loadLyrics(): boolean {
  try {
    const raw = localStorage.getItem(`suno2x:lyrics:${S.audioKey}`);
    if (!raw) return false;
    const o = JSON.parse(raw) as { instrumental: boolean; lines: [string, number | null, boolean?][] };
    S.instrumental = !!o.instrumental;
    if (!Array.isArray(o.lines)) return false;
    S.lines = o.lines.filter(l => Array.isArray(l) && typeof l[0] === 'string').map(([t, s, uncertain]) => ({ ...makeLine(t, typeof s === 'number' && Number.isFinite(s) && s >= 0 && s < duration() ? s : null), uncertain: !!uncertain }));
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ Utilitaires
const fmt = (t: number) => formatTime(t, false);
const format = () => FORMATS.find((f) => f.id === S.formatId) ?? FORMATS[0];
const duration = () => S.audioBuffer?.duration ?? 0;
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'suno2x';

function renderState(width: number, height: number): RenderState {
  return {
    width, height,
    studio: { ...S.studio },
    cues: [...S.cues],
    image: S.image,
    imageW: S.image?.width ?? 1,
    imageH: S.image?.height ?? 1,
    blurred: S.blurred,
    dim: S.dim,
    kenBurns: S.kenBurns,
    pulse: S.pulse,
    viz: S.viz,
    colorA: S.colorA,
    colorB: S.colorB,
    title: S.title,
    artist: S.artist,
    showTitle: S.showTitle,
    showProgress: S.showProgress,
    karaoke: S.karaoke,
    lyrics: S.instrumental ? [] : S.timed.map(l => ({ ...l })),
    analysis: S.analysis,
    clipStart: S.clipStart,
    clipEnd: S.clipEnd || duration() || 1,
  };
}

function applyAccentCss() {
  document.documentElement.style.setProperty('--color-accent', S.colorA);
  document.documentElement.style.setProperty('--color-accent-2', S.colorB);
}

// ------------------------------------------------------------------ Aperçu
function sizeCanvas() {
  if (S.exporting) return;
  const f = format();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const box = stage.getBoundingClientRect();
  const availW = Math.max(100, box.width - 32);
  const availH = Math.max(100, box.height - 32);
  const cssScale = Math.min(availW / f.width, availH / f.height);
  const k = Math.min(1, cssScale * dpr);
  canvas.width = Math.round(f.width * k);
  canvas.height = Math.round(f.height * k);
  canvas.style.width = `${Math.round(f.width * cssScale)}px`;
  canvas.style.height = `${Math.round(f.height * cssScale)}px`;
  canvas.style.aspectRatio = `${f.width} / ${f.height}`;
  invalidate();
}

function previewTime(): number {
  return audioEl.src ? audioEl.currentTime : 0;
}

function loop() {
  const playing = !audioEl.paused;
  if (playing && studioUi?.clipMode() && (audioEl.currentTime >= S.clipEnd || audioEl.currentTime < S.clipStart)) {
    audioEl.currentTime = S.clipStart;
    if (!studioUi.loopClip()) audioEl.pause();
  }
  const time = previewTime();
  updateVideoPreview(time);
  prepareAmbience();
  if (!S.exporting && (playing || dirty)) {
    dirty = false;
    const f = format();
    const k = canvas.width / f.width;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const settings = ambience.current();
    let generated: HTMLCanvasElement | undefined;
    if (settings && previewAmbience) {
      try {
        generated = previewAmbience.frame(settings, S.analysis, time, canvas.width, canvas.height, S.image);
      } catch (error) {
        releaseAmbience();
        ambienceError = true;
        ambienceStatus(error instanceof Error ? error.message : 'Aperçu de l’ambiance interrompu.', true);
      }
    }
    const state = renderState(f.width, f.height);
    state.showViz = settings?.showViz ?? true;
    drawFrame(ctx, state, time, settings ? undefined : previewVideoFrame ?? S.video?.poster, generated);
    studioUi?.drawFeed(canvas);
    updateTransport();
    if (!S.instrumental) highlightActiveLine();
  }
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------ Transport
const playBtn = $<HTMLButtonElement>('play-btn');
const seek = $<HTMLInputElement>('seek-input');
const timeOut = $('time-out');
let seeking = false;

function updateTransport() {
  const start = studioUi?.clipMode() ? S.clipStart : 0;
  const d = studioUi?.clipMode() ? S.clipEnd - start : duration();
  const t = Math.max(0, previewTime() - start);
  if (!seeking && d) seek.value = String(Math.round((t / d) * 1000));
  timeOut.textContent = `${fmt(t)} / ${fmt(d)}`;
  playBtn.classList.toggle('is-playing', !audioEl.paused);
  playBtn.setAttribute('aria-label', audioEl.paused ? 'Lecture' : 'Pause');
}

function togglePlay() {
  if (!audioEl.src) return;
  if (audioEl.paused) {
    if (studioUi?.clipMode() && (audioEl.currentTime < S.clipStart || audioEl.currentTime >= S.clipEnd)) audioEl.currentTime = S.clipStart;
    void audioEl.play();
  }
  else audioEl.pause();
}

playBtn.addEventListener('click', togglePlay);
seek.addEventListener('input', () => {
  seeking = true;
  const start = studioUi?.clipMode() ? S.clipStart : 0;
  const end = studioUi?.clipMode() ? S.clipEnd : duration();
  audioEl.currentTime = start + (Number(seek.value) / 1000) * (end - start);
  invalidate();
});
seek.addEventListener('change', () => (seeking = false));
audioEl.addEventListener('seeked', invalidate);
audioEl.addEventListener('pause', invalidate);
audioEl.addEventListener('ended', () => {
  if (studioUi?.clipMode() && studioUi.loopClip()) { audioEl.currentTime = S.clipStart; void audioEl.play(); }
  invalidate();
});

function updateClipBand() {
  const d = duration();
  const band = $('clip-band');
  if (!d) {
    band.style.width = '0';
    return;
  }
  band.hidden = !!studioUi?.clipMode();
  band.style.left = `${(S.clipStart / d) * 100}%`;
  band.style.width = `${((S.clipEnd - S.clipStart) / d) * 100}%`;
}

// ------------------------------------------------------------------ Dropzones
function setupDrop(kind: 'audio' | 'image', input: HTMLInputElement, onFile: (f: File) => void) {
  const zone = document.querySelector<HTMLElement>(`[data-drop="${kind}"]`)!;
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) onFile(file);
  });
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('is-dragover');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('is-dragover'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('is-dragover');
    const f = e.dataTransfer?.files?.[0];
    if (f) onFile(f);
  });
}

// ------------------------------------------------------------------ Audio
const audioLabel = $('audio-label');
const audioMeta = $('audio-meta');
const titleInput = $<HTMLInputElement>('title-input');
const artistInput = $<HTMLInputElement>('artist-input');

let audioGeneration = 0;
let imageGeneration = 0;
let importsPending = 0;
function updateExportAvailability() { exportBtn.disabled = S.exporting || importsPending > 0 || !S.audioBuffer; }
async function loadAudio(file: File) {
  if (S.exporting) return;
  importsPending++;
  updateExportAvailability();
  lyricsInput.disabled = true;
  titleInput.disabled = true;
  const generation = ++audioGeneration;
  const startingVisual = visualGeneration;
  let startingImage = imageGeneration;
  clearTimeout(lyricsTimer);
  stopTap();
  stopWorker();
  updateAutoBtn();
  audioEl.pause();
  const zone = document.querySelector<HTMLElement>('[data-drop="audio"]')!;
  audioLabel.textContent = file.name;
  audioMeta.textContent = 'Décodage…';
  audioMeta.classList.remove('error_text');
  try {
    const buf = await file.arrayBuffer();
    const ac = new OfflineAudioContext(2, 1, 48000);
    const decoded = await ac.decodeAudioData(buf);
    if (generation !== audioGeneration) return;
    audioMeta.textContent = 'Analyse du spectre… 0 %';
    const analysis = await analyzeAudio(decoded, (p) => { if (generation === audioGeneration) audioMeta.textContent = `Analyse du spectre… ${Math.round(p * 100)} %`; });

    if (generation !== audioGeneration) return;
    const tags = await readTags(file);
    if (generation !== audioGeneration) return;
    timingHistory = [];
    selectedLine = 0;
    const audioKey = `${file.name}:${file.size}`;
    if (S.audioKey && S.audioKey !== audioKey && startingVisual === visualGeneration) {
      // Keep artwork loaded before the first track or selected during this import.
      visualGeneration++;
      startingImage = ++imageGeneration;
      clearCover();
      setVideo(null);
      visualStatus();
    }
    S.audioBuffer = decoded;
    S.analysis = analysis;
    S.audioKey = audioKey;
    if (audioEl.src) URL.revokeObjectURL(audioEl.src);
    audioEl.src = URL.createObjectURL(file);
    audioEl.currentTime = 0;

    // métadonnées Suno (ID3) : titre, artiste, paroles, pochette
    const guess = file.name.replace(/\.[^.]+$/, '').replace(/^[0-9a-f]{6,}[-_]/i, '').replace(/[_]+/g, ' ').replace(/\s*\(\d+\)$/, '').trim();
    S.title = tags.title?.trim() || guess;
    titleInput.value = S.title;
    if (tags.artist?.trim()) {
      S.artist = tags.artist.trim();
      artistInput.value = S.artist;
    }
    const cover = tags.images?.find((i) => i.kind === 'coverFront') ?? tags.images?.[0];
    if (cover && (!S.image || S.imageFromCover) && imageGeneration === startingImage) {
      await loadImage(new Blob([cover.data as BlobPart], { type: cover.mimeType }), 'Pochette Suno (intégrée au MP3)', true);
    }

    if (!cover && S.imageFromCover && imageGeneration === startingImage) {
      clearCover();
      refreshVisual();
      renderPalettes();
    }
    if (generation !== audioGeneration) return;
    S.studio = readStudio(`suno2x:studio:${S.audioKey}`);
    studioUi?.refresh();
    audioMeta.textContent = `${fmt(decoded.duration)} · ${decoded.numberOfChannels > 1 ? 'stéréo' : 'mono'}`;
    zone.classList.add('is-loaded');
    $('preview-empty').hidden = true;
    playBtn.disabled = false;
    seek.disabled = false;
    updateExportAvailability();

    // paroles mémorisées pour ce fichier ?
    if (loadLyrics()) {
      $<HTMLInputElement>('instrumental-input').checked = S.instrumental;
      $('lyrics-wrapper').classList.toggle('is-disabled', S.instrumental);
      lyricsInput.value = S.lines.map((l) => l.text).join('\n');
    } else {
      // paroles intégrées par Suno, sinon on repart à vide
      const { text: lyr, lang } = extractLyrics(tags);
      if (lang && !langSelect.value) langSelect.value = lang;
      S.lines = [];
      S.instrumental = false;
      $<HTMLInputElement>('instrumental-input').checked = false;
      $('lyrics-wrapper').classList.remove('is-disabled');
      lyricsInput.value = lyr;
      if (lyr) S.lines = parseLyrics(lyr);
      lyricsSource.hidden = !lyr;
    }
    resetClip();
    restoreClip();
    audioEl.currentTime = S.clipStart;
    lyricsChanged(false);

    invalidate();
  } catch (e) {
    if (generation !== audioGeneration) return;
    console.error(e);
    audioMeta.textContent = 'Impossible de lire ce fichier audio.';
    audioMeta.classList.add('error_text');
  } finally { importsPending--; updateExportAvailability(); updateAutoBtn(); refreshTimingControls();
    if (generation === audioGeneration) { lyricsInput.disabled = false; titleInput.disabled = false; }
  }
}

const ISO_LANG: Record<string, string> = { eng: 'english', fra: 'french', fre: 'french', spa: 'spanish', por: 'portuguese', ita: 'italian', deu: 'german', ger: 'german' };

/** Paroles intégrées : champ standard, ou TXXX « lyrics-xxx » utilisé par Suno */
function extractLyrics(tags: MetadataTags): { text: string; lang: string | null } {
  if (tags.lyrics?.trim()) return { text: tags.lyrics.trim(), lang: null };
  const txxx = tags.raw?.TXXX;
  if (txxx && typeof txxx === 'object' && !(txxx instanceof Uint8Array)) {
    for (const [k, v] of Object.entries(txxx as Record<string, string>)) {
      const m = /^lyrics(?:[-_ ]([a-z]{3}))?$/i.exec(k.trim());
      if (m && typeof v === 'string' && v.trim()) return { text: v.trim(), lang: ISO_LANG[m[1]?.toLowerCase() ?? ''] ?? null };
    }
  }
  return { text: '', lang: null };
}

async function readTags(file: File): Promise<MetadataTags> {
  try {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try { return await input.getMetadataTags(); } finally { input.dispose(); }
  } catch (e) {
    console.warn('Métadonnées illisibles', e);
    return {};
  }
}

titleInput.addEventListener('input', () => {
  S.title = titleInput.value;
  invalidate();
});
artistInput.addEventListener('input', () => {
  S.artist = artistInput.value;
  savePrefs();
  invalidate();
});

// ------------------------------------------------------------------ Visuel
let imageName = '';
let imageUrl = '';
let videoThumbnail = '';
let visualGeneration = 0;
const videoSpeed = $<HTMLSelectElement>('video-speed');
let previewReader: ReturnType<typeof createBackgroundReader> | undefined;
let previewVideoFrame: BackgroundVideo['poster'] | undefined;
let previewPending = false;
let previewTarget = NaN;
let previewFailed = false;

function resetVideoPreview() {
  const reader = previewReader;
  previewReader = undefined;
  reader?.close();
  previewVideoFrame = undefined;
  previewPending = false;
  previewTarget = NaN;
  previewFailed = false;
  invalidate();
}

function updateVideoPreview(time: number) {
  const source = S.video;
  if (!source || ambience.active() || S.exporting || previewPending || previewFailed) return;
  const elapsed = Math.floor(Math.max(0, time - S.clipStart) * FPS) / FPS;
  const target = loopTimestamp(elapsed, S.videoSpeed, source.start, source.duration);
  if (target === previewTarget) return;
  previewTarget = target;
  const reader = previewReader ??= createBackgroundReader(source, 720);
  previewPending = true;
  void reader.frameAt(target, 0.25).then(frame => {
    if (reader !== previewReader) return;
    previewVideoFrame = frame;
    invalidate();
  }).catch((error: unknown) => {
    if (reader !== previewReader) return;
    resetVideoPreview();
    previewFailed = true;
    console.warn('Aperçu du fond vidéo indisponible', error);
    visualStatus('Aperçu vidéo interrompu. Réimporte le MP4 pour réessayer.', true);
  }).finally(() => {
    if (reader === previewReader) previewPending = false;
  });
}

function visualStatus(message = '', failed = false) {
  const status = $('visual-status');
  status.textContent = message;
  status.classList.toggle('error_text', failed);
  status.hidden = !message;
}

function setImageThumbnail(file: Blob | null) {
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = file ? URL.createObjectURL(file) : '';
}

function clearCover() {
  S.image?.close();
  S.image = null;
  S.blurred = null;
  S.imageFromCover = false;
  imageName = '';
  setImageThumbnail(null);
}

function refreshVisual() {
  $('image-label').textContent = S.video?.file.name ?? (S.image ? imageName : 'Choisir une image ou une vidéo');
  $('visual-meta').textContent = S.video
    ? `${S.video.width}×${S.video.height} · ${new Intl.NumberFormat('fr', { maximumFractionDigits: 2 }).format(S.video.duration)} s · boucle sans son`
    : 'JPG, PNG, WebP ou MP4';
  const thumb = S.video ? videoThumbnail : imageUrl;
  $('image-thumb').style.backgroundImage = thumb ? `url(${thumb})` : '';
  document.querySelector('[data-drop="image"]')!.classList.toggle('is-loaded', !!thumb);
  $('video-settings').hidden = !S.video || ambience.active();
  $('classic-visual-settings').hidden = ambience.active();
  ambience.setThumbnail(imageUrl);
  $('image-blur-field').hidden = !!S.video;
  updateWeightUi();
}

function setVideo(source: BackgroundVideo | null, thumbnail = '') {
  S.video = source;
  S.videoSpeed = 1;
  videoSpeed.value = '1';
  videoThumbnail = thumbnail;
  resetVideoPreview();
  refreshVisual();
  renderPalettes();
  if (S.palette === 'auto' || S.palette === 'neon') applyPalette('auto');
  studioUi?.markChanged();
}

async function loadVisual(file: File) {
  if (S.exporting) return;
  const generation = ++visualGeneration;
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif|bmp|heic)$/i.test(file.name)) {
    await loadImage(file, file.name, false, generation);
    return;
  }
  if (file.type !== 'video/mp4' && !/\.mp4$/i.test(file.name)) {
    visualStatus('Choisis une image ou une vidéo MP4. Pour la vidéo, privilégie le H.264.', true);
    return;
  }
  importsPending++;
  updateExportAvailability();
  visualStatus('Lecture du MP4…');
  try {
    const source = await inspectBackgroundVideo(file);
    if (generation !== visualGeneration) return;
    const thumb = document.createElement('canvas');
    thumb.width = thumb.height = 96;
    const edge = Math.min(source.poster.width, source.poster.height);
    thumb.getContext('2d')!.drawImage(source.poster, (source.poster.width - edge) / 2, (source.poster.height - edge) / 2, edge, edge, 0, 0, 96, 96);
    ambience.useMedia();
    setVideo(source, thumb.toDataURL('image/jpeg', 0.8));
    visualStatus();
  } catch (error) {
    if (generation !== visualGeneration) return;
    console.warn('Import du fond vidéo impossible', error);
    visualStatus(error instanceof Error && /^(Ce |La |Impossible )/.test(error.message)
      ? error.message
      : 'Impossible de lire ce MP4. Essaie une vidéo MP4 encodée en H.264.', true);
  } finally {
    importsPending--;
    updateExportAvailability();
  }
}

videoSpeed.addEventListener('change', () => {
  S.videoSpeed = Number(videoSpeed.value);
  previewTarget = NaN;
  invalidate();
});
$('video-remove').addEventListener('click', () => {
  if (S.exporting) return;
  visualGeneration++;
  setVideo(null);
  visualStatus();
});

async function loadImage(file: Blob, name: string, fromCover: boolean, visualRequest = visualGeneration) {
  if (S.exporting) return;
  importsPending++;
  updateExportAvailability();
  const generation = ++imageGeneration;
  const audioVersion = audioGeneration;
  if (!fromCover) visualStatus('Lecture de l’image…');
  try {
    let bmp = await createImageBitmap(file);
    const max = 2400;
    if (Math.max(bmp.width, bmp.height) > max) {
      const k = max / Math.max(bmp.width, bmp.height);
      const small = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high' });
      bmp.close();
      bmp = small;
    }
    if (generation !== imageGeneration || (fromCover ? audioVersion !== audioGeneration : visualRequest !== visualGeneration)) {
      bmp.close();
      return;
    }
    S.image?.close();
    S.image = bmp;
    studioUi?.markChanged();
    rebuildBlur();
    S.imageFromCover = fromCover;

    imageName = name;
    setImageThumbnail(file);
    if (!fromCover) {
      setVideo(null);
      visualStatus();
    } else {
      refreshVisual();
      renderPalettes();
      if (!S.video && (S.palette === 'auto' || S.palette === 'neon')) applyPalette('auto');
    }
    invalidate();
  } catch (e) {
    if (generation !== imageGeneration || fromCover || visualRequest !== visualGeneration) return;
    console.error(e);
    visualStatus('Image illisible, essaie un JPG ou PNG.', true);
  } finally { importsPending--; updateExportAvailability(); updateAutoBtn(); refreshTimingControls(); }
}

function rebuildBlur() {
  S.blurred = S.image ? makeBlurred(S.image, S.image.width, S.image.height, S.blur) : null;
  invalidate();
}

const blurInput = $<HTMLInputElement>('blur-input');
const dimInput = $<HTMLInputElement>('dim-input');
let blurTimer = 0;
blurInput.addEventListener('input', () => {
  S.blur = Number(blurInput.value);
  $('blur-out').textContent = String(S.blur);
  clearTimeout(blurTimer);
  blurTimer = window.setTimeout(() => {
    rebuildBlur();
    savePrefs();
  }, 60);
});
dimInput.addEventListener('input', () => {
  S.dim = Number(dimInput.value) / 100;
  $('dim-out').textContent = `${dimInput.value} %`;
  savePrefs();
  invalidate();
});

function bindToggle(id: string, key: 'kenBurns' | 'pulse' | 'showTitle' | 'showProgress' | 'karaoke' | 'premium', after?: () => void) {
  const el = $<HTMLInputElement>(id);
  el.checked = S[key];
  el.addEventListener('change', () => {
    S[key] = el.checked;
    savePrefs();
    after?.();
    invalidate();
  });
}

// ------------------------------------------------------------------ Style
function renderViz() {
  document.querySelectorAll<HTMLButtonElement>('#viz-group .segmented_item').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.value === S.viz));
  });
}
document.querySelectorAll<HTMLButtonElement>('#viz-group .segmented_item').forEach((b) =>
  b.addEventListener('click', () => {
    S.viz = b.dataset.value as VizStyle;
    renderViz();
    updateWeightUi();
    savePrefs();
    invalidate();
  }),
);

const colorA = $<HTMLInputElement>('color-a');
const colorB = $<HTMLInputElement>('color-b');

function applyPalette(id: string) {
  if (id === 'auto') {
    const source = S.video?.poster ?? S.image;
    if (!source) return;
    [S.colorA, S.colorB] = extractAccent(source);
  } else {
    const p = PALETTES.find((x) => x.id === id);
    if (!p) return;
    S.colorA = p.a;
    S.colorB = p.b;
  }
  S.palette = id;
  colorA.value = S.colorA;
  colorB.value = S.colorB;
  applyAccentCss();
  renderPalettes();
  savePrefs();
  invalidate();
}

function renderPalettes() {
  const box = $('palette-group');
  box.innerHTML = '';
  if (S.video || S.image) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'palette_item is-auto';
    b.title = 'Couleurs extraites du visuel';
    b.textContent = 'AUTO';
    b.style.backgroundImage = $('image-thumb').style.backgroundImage;
    b.setAttribute('aria-pressed', String(S.palette === 'auto'));
    b.addEventListener('click', () => applyPalette('auto'));
    box.append(b);
  }
  for (const p of PALETTES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'palette_item';
    b.title = p.id;
    b.style.background = `linear-gradient(135deg, ${p.a}, ${p.b})`;
    b.setAttribute('aria-pressed', String(S.palette === p.id));
    b.addEventListener('click', () => applyPalette(p.id));
    box.append(b);
  }
}

for (const [el, key] of [[colorA, 'colorA'], [colorB, 'colorB']] as const) {
  el.addEventListener('input', () => {
    S[key] = el.value;
    S.palette = 'custom';
    applyAccentCss();
    renderPalettes();
    savePrefs();
    invalidate();
  });
}

// ------------------------------------------------------------------ Format & extrait
function renderFormats() {
  const box = $('format-group');
  box.innerHTML = '';
  for (const f of FORMATS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'format_item';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(f.id === S.formatId));
    const k = 26 / Math.max(f.width, f.height);
    b.innerHTML = `<span class="format_shape" style="width:${Math.round(f.width * k)}px;height:${Math.round(f.height * k)}px"></span>
      <span class="format_label">${f.label}</span><span class="format_hint">${f.hint}</span>`;
    b.title = `${f.width} × ${f.height}`;
    b.addEventListener('click', () => {
      S.formatId = f.id;
      renderFormats();
      sizeCanvas();
      updateWeightUi();
      savePrefs();
    });
    box.append(b);
  }
}

const clipStartInput = $<HTMLInputElement>('clip-start');
const clipEndInput = $<HTMLInputElement>('clip-end');

function maxLen() {
  return S.premium ? Infinity : X_FREE_MAX;
}

function resetClip() {
  const d = duration();
  S.clipStart = 0;
  S.clipEnd = Math.min(d, maxLen());
  syncClipUi();
}

function syncClipUi() {
  const d = duration();
  clipStartInput.value = fmt(S.clipStart);
  clipEndInput.value = fmt(S.clipEnd);
  const notice = $('clip-notice');
  const len = S.clipEnd - S.clipStart;
  if (!S.premium && d > X_FREE_MAX) {
    notice.hidden = false;
    notice.textContent = `Le morceau dure ${fmt(d)} : sans X Premium, une vidéo est limitée à 2:20. Extrait retenu : ${fmt(S.clipStart)} → ${fmt(S.clipEnd)}. Règle « Début » sur ton meilleur passage.`;
  } else if (d && len < d - 0.5) {
    notice.hidden = false;
    notice.textContent = `Extrait de ${fmt(len)} sur ${fmt(d)}.`;
  } else notice.hidden = true;
  S.cues = hookCues(S.analysis, S.clipStart, S.clipEnd);
  studioUi?.refreshClip();
  renderLines();
  updateClipBand();
  updateWeightUi();
  invalidate();
}

function updateWeightUi() {
  document.querySelectorAll<HTMLButtonElement>('#weight-group .segmented_item').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.value === S.weight));
  });
  const f = format();
  const len = Math.max(0, (S.clipEnd || duration()) - S.clipStart) || X_FREE_MAX;
  const mb = estimateMb(f.width, f.height, S.weight, len);
  const label = { light: 'Léger : plus compact, détails un peu plus doux', balanced: 'Équilibré : recommandé pour X', max: 'Max : qualité maximale, fichier lourd' }[S.weight];
  let txt = `${label}. Jusqu’à ~${Math.round(mb)} Mo pour ${fmt(len)}.`;
  // avec Vinyle le disque tourne en continu : figer le fond ne réduit pas le poids (mesuré)
  if (!ambience.active() && !S.video && S.viz !== 'radial' && (S.kenBurns || S.pulse)) txt += ' Astuce : désactiver le zoom et la pulsation peut réduire la taille du fichier.';
  $('weight-hint').textContent = txt;
}

function restoreClip() {
  try {
    const raw = localStorage.getItem(`suno2x:clip:${S.audioKey}`);
    if (raw) {
      const [s, e] = JSON.parse(raw) as [number, number];
      applyClip(s, e);
    }
  } catch { /* ignore */ }
}

function applyClip(start: number, end: number) {
  const d = duration();
  if (!d || !Number.isFinite(start) || !Number.isFinite(end)) return;
  stopTap();
  stopWorker();
  let s = Math.min(Math.max(0, start), Math.max(0, d - 1));
  let e = Math.min(d, Math.max(s + 1, end));
  if (e - s > maxLen()) e = s + maxLen();
  S.clipStart = s;
  S.clipEnd = e;
  try {
    localStorage.setItem(`suno2x:clip:${S.audioKey}`, JSON.stringify([s, e]));
  } catch { /* ignore */ }
  syncClipUi();
}

clipStartInput.addEventListener('change', () => {
  const v = parseTime(clipStartInput.value);
  if (v === null) return syncClipUi();
  const keepLen = S.clipEnd - S.clipStart;
  applyClip(v, S.premium ? S.clipEnd : v + keepLen);
});
clipEndInput.addEventListener('change', () => {
  const v = parseTime(clipEndInput.value);
  if (v === null) return syncClipUi();
  applyClip(S.clipStart, v);
});
$('clip-here-btn').addEventListener('click', () => {
  const t = previewTime();
  applyClip(t, S.premium ? duration() : t + X_FREE_MAX);
});

// ------------------------------------------------------------------ Paroles
const lyricsInput = $<HTMLTextAreaElement>('lyrics-input');
const lyricsSource = $('lyrics-source');
const linesList = $<HTMLOListElement>('lines-list');
const syncComp = $('sync-component');
let lyricsTimer = 0;
let selectedLine = 0;
type TimingSnapshot = { lines: LyricLine[]; selected: number; tapIndex: number; time: number };
let timingHistory: TimingSnapshot[] = [];
const timingFeedback = (text: string) => { $('timing-feedback').textContent = text; };

function checkpoint() {
  timingHistory.push({ lines: S.lines.map(l => ({ ...l })), selected: selectedLine, tapIndex: S.tapIndex, time: previewTime() });
  if (timingHistory.length > 50) timingHistory.shift();
  $<HTMLButtonElement>('timing-undo').disabled = false;
}
function refreshTimingControls() {
  selectedLine = Math.max(0, Math.min(selectedLine, S.lines.length - 1));
  const select = $<HTMLSelectElement>('timing-line');
  select.replaceChildren(...S.lines.map((l, i) => {
    const option = document.createElement('option');
    option.value = String(i); option.textContent = `${i + 1}. ${l.text}`; return option;
  }));
  select.value = String(selectedLine);
  const line = S.lines[selectedLine];
  $<HTMLInputElement>('timing-value').value = line?.start != null ? formatTime(line.start) : '';
  $<HTMLButtonElement>('timing-undo').disabled = timingHistory.length === 0;
  for (const id of ['timing-now', 'timing-listen', 'tap-start-btn']) $<HTMLButtonElement>(id).disabled = !S.audioBuffer || importsPending > 0;
}
function undoTiming() {
  stopWorker(); audioEl.pause();
  const previous = timingHistory.pop();
  if (!previous) return;
  S.lines = previous.lines.map(l => ({ ...l })); selectedLine = previous.selected; S.tapIndex = previous.tapIndex;
  lyricsInput.value = S.lines.map(l => l.text).join('\n');
  audioEl.currentTime = previous.time;
  tapComp.hidden = S.tapIndex < 0;
  $('tap-start-btn').hidden = S.tapIndex >= 0;
  lyricsChanged();
  if (S.tapIndex >= 0) updateTapUi();
  timingFeedback('Correction annulée : les temps précédents sont restaurés.');
}
function correctOffset(delta: number) {
  if (!S.lines.length) return;
  stopWorker(); stopTap();
  const scope = $<HTMLSelectElement>('timing-scope').value as TimingScope;
  const next = shiftTiming(S.lines, selectedLine, scope, delta, duration() || 1e9);
  const index = S.lines.findIndex((l, i) => l.start !== next[i].start);
  if (index < 0) { timingFeedback('Aucun déplacement possible : vérifie la sélection et les temps voisins.'); return; }
  const actual = next[index].start! - S.lines[index].start!;
  checkpoint(); S.lines = next; lyricsChanged();
  timingFeedback(`Décalage appliqué : ${actual > 0 ? '+' : ''}${actual.toFixed(2)} s${Math.abs(actual - delta) > 0.001 ? ' (limité pour ne pas dépasser les temps voisins)' : ''}.`);
}
function correctTo(value: number | null) {
  if (value === null || !Number.isFinite(value) || value < 0 || value >= (duration() || 1e9)) { timingFeedback('Indique un temps valide dans le morceau.'); return; }
  const line = S.lines[selectedLine];
  if (!line) return;
  if (line.start !== null) { correctOffset(value - line.start); return; }
  const next = setTiming(S.lines, selectedLine, value, duration() || 1e9);
  if (!next) { timingFeedback('Ce temps doit être compris entre ceux des lignes voisines.'); return; }
  stopWorker(); stopTap(); checkpoint(); S.lines = next; lyricsChanged();
  timingFeedback('Ligne calée. Les autres temps sont conservés.');
}
$('timing-line').addEventListener('change', () => { selectedLine = Number($<HTMLSelectElement>('timing-line').value); renderLines(); });
$('timing-apply').addEventListener('click', () => correctTo(parseTime($<HTMLInputElement>('timing-value').value)));
$('timing-now').addEventListener('click', () => correctTo(previewTime()));
$('timing-listen').addEventListener('click', () => {
  if (!audioEl.src) return;
  $<HTMLSelectElement>('preview-mode').value = 'full'; updateClipBand();
  audioEl.currentTime = Math.max(0, (S.lines[selectedLine]?.start ?? S.clipStart) - 2);
  void audioEl.play();
});
$('timing-undo').addEventListener('click', undoTiming);
$('timing-reset').addEventListener('click', () => {
  clearTimeout(lyricsTimer); onLyricsText(); stopWorker(); stopTap(); audioEl.pause(); checkpoint();
  S.lines = S.lines.map(l => ({ ...l, start: null, uncertain: false })); selectedLine = 0;
  lyricsChanged(); timingFeedback('Calage remis à blanc. Le texte est conservé. Tu peux annuler cette opération.');
});


function lyricsChanged(save = true) {
  if (save) studioUi?.markChanged();
  S.timed = toTimed(S.lines, duration() || 1e9);
  renderLines();
  if (save) saveLyrics();
  invalidate();
}

function onLyricsText() {
  let text = lyricsInput.value;
  if (isLrc(text)) {
    S.lines = parseLyrics(text);
    // on affiche le texte brut, les temps vivent dans la liste
    text = S.lines.map((l) => l.text).join('\n');
    lyricsInput.value = text;
  } else {
    const prev = S.lines;
    const next = parseLyrics(text);
    // conserve les timings existants quand c'est possible
    const sameCount = prev.length === next.length;
    next.forEach((l, i) => {
      if (prev[i] && (sameCount || prev[i].text === l.text)) {
        l.id = prev[i].id;
        l.start = prev[i].start;
        l.uncertain = prev[i].uncertain || prev[i].text !== l.text;
      }
    });
    S.lines = next;
  }
  lyricsChanged();
}
lyricsInput.addEventListener('input', () => {
  stopWorker();
  stopTap();
  timingHistory = [];
  $<HTMLButtonElement>('timing-undo').disabled = true;
  lyricsSource.hidden = true;
  clearTimeout(lyricsTimer);
  onLyricsText();
});

$('instrumental-input').addEventListener('change', (e) => {
  S.instrumental = (e.target as HTMLInputElement).checked;
  $('lyrics-wrapper').classList.toggle('is-disabled', S.instrumental);
  if (S.instrumental) { stopTap(); stopWorker(); }
  saveLyrics();
  invalidate();
});

function renderLines() {
  syncComp.hidden = S.lines.length === 0;
  const synced = S.lines.filter((l) => l.start !== null).length;
  const inClip = S.timed.filter(l => l.start < S.clipEnd && l.end > S.clipStart).length;
  const uncertain = S.lines.filter(l => l.uncertain && l.start !== null && l.start < S.clipEnd && l.start >= S.clipStart).length;
  $('sync-status').textContent = `${inClip} dans l’extrait · ${uncertain} à vérifier · ${S.lines.length - synced} non calées`;
  $<HTMLButtonElement>('lrc-export-btn').disabled = synced === 0;
  $('tap-start-btn').textContent = 'Reprendre au tap depuis cette ligne';
  refreshTimingControls();
  updateAutoBtn();

  linesList.innerHTML = '';
  S.lines.forEach((l, i) => {
    const li = document.createElement('li');
    li.className = 'lines_item';
    li.dataset.idx = String(i);
    const outside = l.start !== null && !S.timed.some(t => t.start === l.start && t.start < S.clipEnd && t.end > S.clipStart);
    li.classList.toggle('is-outside', outside);
    if (l.uncertain) {
      li.classList.add('is-uncertain');
      li.title = 'Calage automatique incertain : vérifie ce temps';
    }
    if (i === S.tapIndex) li.classList.add('is-next');
    const inp = document.createElement('input');
    inp.className = 'lines_time' + (l.start === null ? ' is-empty' : '');
    inp.value = l.start === null ? '' : formatTime(l.start);
    inp.placeholder = '--:--.--';
    inp.setAttribute('aria-label', `Début de la ligne ${i + 1}`);
    inp.addEventListener('change', () => {
      const value = parseTime(inp.value);
      const next = setTiming(S.lines, i, value, duration() || 1e9);
      if ((value === null && inp.value.trim()) || !next) { timingFeedback('Temps invalide : garde un ordre croissant dans la durée du morceau.'); renderLines(); return; }
      stopWorker(); checkpoint(); S.lines = next; selectedLine = i; lyricsChanged();
    });
    const txt = document.createElement('button');
    txt.type = 'button';
    txt.setAttribute('aria-pressed', String(i === selectedLine));
    txt.className = 'lines_text';
    txt.textContent = `${outside ? 'Hors extrait · ' : l.uncertain ? '⚠ ' : l.start === null ? 'Non calée · ' : ''}${l.text}`;
    txt.title = 'Sélectionner cette ligne pour corriger son calage';
    txt.addEventListener('click', () => {
      selectedLine = i;
      refreshTimingControls();
      renderLines();
    });
    li.append(inp, txt);
    linesList.append(li);
  });
  lastActive = -2;
}

function scrollLine(el: HTMLElement) {
  const top = el.getBoundingClientRect().top - linesList.getBoundingClientRect().top;
  if (top < 0) linesList.scrollTop += top;
  else if (top + el.offsetHeight > linesList.clientHeight) linesList.scrollTop += top + el.offsetHeight - linesList.clientHeight;
}
let lastActive = -2;
function highlightActiveLine() {
  const t = previewTime();
  let idx = -1;
  S.lines.forEach((l, i) => {
    if (l.start !== null && l.start <= t && (idx < 0 || l.start >= (S.lines[idx].start ?? 0))) idx = i;
  });
  if (idx === lastActive) return;
  linesList.querySelector('.is-active')?.classList.remove('is-active');
  const el = linesList.children[idx] as HTMLElement | undefined;
  if (el) {
    el.classList.add('is-active');
    if (!audioEl.paused) scrollLine(el);
  }
  lastActive = idx;
}

document.querySelectorAll<HTMLButtonElement>('[data-offset]').forEach((b) =>
  b.addEventListener('click', () => {
    correctOffset(Number(b.dataset.offset));
  }),
);

// --- Calage automatique (Whisper)
const autoBtn = $<HTMLButtonElement>('auto-sync-btn');
const langSelect = $<HTMLSelectElement>('lang-select');
let worker: Worker | null = null;
let asrGeneration = 0;
let asrPreparing = false;

function updateAutoBtn() {
  autoBtn.disabled = !S.audioBuffer || !!worker || asrPreparing || importsPending > 0;
  autoBtn.textContent = S.lines.length ? '✦ Caler automatiquement' : '✦ Transcrire et caler';
}

/** Mono 16 kHz pour Whisper */
async function to16k(buf: AudioBuffer, start: number, end: number): Promise<Float32Array> {
  const len = Math.max(0.5, end - start);
  const ctx = new OfflineAudioContext(1, Math.ceil(len * 16000), 16000);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start(0, start, len);
  const out = await ctx.startRendering();
  return out.getChannelData(0);
}

const ASR_FLAG = 'suno2x:asr-running';
const IS_MOBILE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function stopWorker() {
  asrGeneration++;
  asrPreparing = false;
  try {
    sessionStorage.removeItem(ASR_FLAG);
  } catch { /* ignore */ }
  worker?.terminate();
  worker = null;
  $('auto-progress').hidden = true;
  $('auto-hint').hidden = false;
  updateAutoBtn();
}

autoBtn.addEventListener('click', async () => {
  if (!S.audioBuffer || worker || asrPreparing || importsPending) return;
  clearTimeout(lyricsTimer);
  onLyricsText();
  const synced = S.lines.some((l) => l.start !== null);

  if (synced && !confirm('Recaler les lignes de cet extrait ? Les temps hors extrait sont conservés. Tu pourras annuler cette passe.')) return;
  stopTap();
  audioEl.pause();
  const fill = $('auto-fill');
  const status = $('auto-status');
  status.classList.remove('error_text');
  $('auto-progress').hidden = false;
  $('auto-hint').hidden = true;
  fill.style.width = '0%';
  status.textContent = 'Préparation de l’audio…';
  $('auto-cancel').hidden = false;

  const lang = langSelect.value || guessLanguage(S.lines.map((l) => l.text).join(' ')) || null;
  // seul l'extrait retenu est écouté : plus rapide et beaucoup moins de mémoire
  const from = S.clipStart;
  const to = S.clipEnd || duration();
  const targets = alignmentTargets(S.lines, from, to);
  if (S.lines.length && !targets.length) { stopWorker(); timingFeedback('Aucune ligne ciblée dans cet extrait. Corrige les temps ou remets le calage à blanc avant de relancer.'); return; }
  const generation = ++asrGeneration;
  asrPreparing = true;
  updateAutoBtn();
  let audio: Float32Array;
  try { audio = await to16k(S.audioBuffer, from, to); }
  catch { if (generation !== asrGeneration) return; stopWorker(); status.textContent = 'Préparation audio impossible. Réduis l’extrait et réessaie.'; $('auto-progress').hidden = false; return; }
  if (generation !== asrGeneration) return;
  asrPreparing = false;
  const model = IS_MOBILE && lang === 'english' ? MODEL_TINY_EN : MODEL_BASE;
  try {
    sessionStorage.setItem(ASR_FLAG, '1');
  } catch { /* ignore */ }
  try { worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' }); }
  catch { stopWorker(); timingFeedback('Impossible de démarrer le calage automatique dans ce navigateur. Le calage existant est conservé.'); return; }
  updateAutoBtn();
  const t0 = performance.now();

  worker.onmessage = (e: MessageEvent) => {
    if (generation !== asrGeneration) return;
    const m = e.data;
    if (m.type === 'download') {
      const p = m.total ? m.loaded / m.total : 0;
      fill.style.width = `${Math.round(p * 30)}%`;
      status.textContent = `Téléchargement du modèle… ${(m.loaded / 1048576).toFixed(0)} / ${(m.total / 1048576).toFixed(0)} Mo`;
    } else if (m.type === 'transcribe') {
      fill.style.width = `${Math.round(30 + m.progress * 70)}%`;
      status.textContent = `Écoute du chant… ${Math.round(m.progress * 100)} %`;
    } else if (m.type === 'done') {
      const words = (m.words as AsrWord[]).map((w) => ({ ...w, start: w.start + from, end: w.end + from }));
      applyAsr(words, from, to, targets);
      stopWorker();
      console.info(`Calage auto : ${(m.words as AsrWord[]).length} mots en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    } else if (m.type === 'error') {
      stopWorker();
      $('auto-progress').hidden = false;
      status.textContent = /fetch|network|load/i.test(m.message)
        ? 'Impossible de télécharger le modèle Whisper (huggingface.co inaccessible). Vérifie ta connexion ou cale au tap.'
        : `Échec du calage auto : ${m.message}`;
      status.classList.add('error_text');
      $('auto-cancel').hidden = true;
    }
  };
  worker.onerror = () => { stopWorker(); $('auto-progress').hidden = false; status.textContent = 'Le calage a échoué. Réduis l’extrait et réessaie.'; };
  $('auto-cancel').hidden = false;
  try { worker.postMessage({ type: 'run', audio, language: lang, model }, [audio.buffer]); }
  catch { stopWorker(); timingFeedback('Impossible de transmettre l’audio au calage automatique. Réessaie avec un extrait plus court.'); }
});
$('auto-cancel').addEventListener('click', stopWorker);

function applyAsr(words: AsrWord[], from: number, to: number, targets: number[]) {
  const valid = words.filter(w => Number.isFinite(w.start) && Number.isFinite(w.end) && w.start >= from && w.start < to && w.text.trim());
  if (!valid.length) { timingFeedback('Aucune voix détectée : le calage existant est conservé.'); return; }
  if (S.lines.length) {
    // Always use partial alignment: no fabricated timestamps before/after recognised words.
    const res = alignLines(targets.map(i => S.lines[i].text), valid, duration(), true);
    if (!res.some(r => r.start !== null)) { timingFeedback('Aucune correspondance fiable : le calage existant est conservé.'); return; }
    const next = mergeAlignment(S.lines, targets, res, from, to);
    if (!targets.some(i => next[i].start !== null)) { timingFeedback('Les temps détectés ne sont pas cohérents avec cet extrait : le calage existant est conservé.'); return; }
    checkpoint();
    S.lines = next;
  } else {
    checkpoint();
    S.lines = wordsToLines(valid).map(w => ({ ...makeLine(w.text, +w.start.toFixed(2)), uncertain: false }));
    lyricsInput.value = S.lines.map(l => l.text).join('\n');
  }
  lyricsChanged();
  timingFeedback('Passe terminée. Vérifie les lignes signalées ; « Annuler la correction » restaure la passe précédente.');
}

// --- Import / export LRC
const lrcInput = $<HTMLInputElement>('lrc-input');
$('lrc-import-btn').addEventListener('click', () => lrcInput.click());
lrcInput.addEventListener('change', async () => {
  const f = lrcInput.files?.[0];
  if (!f) return;
  const generation = audioGeneration;
  const text = await f.text();
  if (generation !== audioGeneration || S.exporting) return;
  stopWorker(); stopTap(); checkpoint();
  clearTimeout(lyricsTimer);
  lyricsInput.value = text;
  lrcInput.value = '';
  onLyricsText();
});
$('lrc-export-btn').addEventListener('click', () => {
  const blob = new Blob([toLrc(S.lines, { title: S.title, artist: S.artist })], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${slug(S.title)}.lrc`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// --- Synchro au tap
const tapComp = $('tap-component');
const tapNext = $('tap-next');

function updateTapUi() {
  const l = S.lines[S.tapIndex];
  tapNext.textContent = l ? `→ ${l.text}` : 'Terminé ✓';
  linesList.querySelector('.is-next')?.classList.remove('is-next');
  const el = linesList.children[S.tapIndex] as HTMLElement | undefined;
  el?.classList.add('is-next');
  if (el) scrollLine(el);
}

function startTap() {
  if (!audioEl.src || !S.lines.length) return;
  clearTimeout(lyricsTimer);
  onLyricsText();
  stopWorker();
  const i = Math.min(selectedLine, S.lines.length - 1);
  $<HTMLSelectElement>('preview-mode').value = 'full';
  updateClipBand();
  S.tapIndex = i;
  const lineStart = S.lines[i].start;
  const prevStart = i > 0 ? S.lines[i - 1].start : null;
  audioEl.currentTime = Math.max(0, lineStart !== null ? lineStart - 2 : prevStart ?? S.clipStart);
  tapComp.hidden = false;
  $('tap-start-btn').hidden = true;
  updateTapUi();
  void audioEl.play();
}

function stopTap() {
  S.tapIndex = -1;
  tapComp.hidden = true;
  $('tap-start-btn').hidden = false;
  renderLines();
}

function tap() {
  if (S.tapIndex < 0 || S.tapIndex >= S.lines.length) return;
  if (audioEl.paused) void audioEl.play();
  const t = Math.max(0, audioEl.currentTime - TAP_LATENCY);
  const previous = S.lines.slice(0, S.tapIndex).reverse().find(l => l.start !== null)?.start;
  if (previous != null && t <= previous) { timingFeedback('Attends le début de cette ligne : son temps doit suivre la précédente.'); return; }
  checkpoint();
  const line = S.lines[S.tapIndex];
  line.start = +t.toFixed(2);
  line.uncertain = false;
  // les lignes suivantes déjà calées avant ce point deviennent incohérentes → on les efface
  for (let j = S.tapIndex + 1; j < S.lines.length; j++) {
    const s = S.lines[j].start;
    if (s !== null && s <= t) S.lines[j].start = null;
  }
  S.tapIndex++;
  selectedLine = Math.min(S.tapIndex, S.lines.length - 1);
  lyricsChanged();
  if (S.tapIndex >= S.lines.length) {
    audioEl.pause();
    stopTap();
    timingFeedback('Calage au tap terminé.');
  } else updateTapUi();
}

function undoTap() { undoTiming(); }

$('tap-start-btn').addEventListener('click', startTap);
$('tap-btn').addEventListener('click', tap);
$('tap-undo-btn').addEventListener('click', undoTap);
$('tap-stop-btn').addEventListener('click', () => {
  audioEl.pause();
  stopTap();
});

document.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'VIDEO'].includes(tag) || (e.target as HTMLElement).isContentEditable) return;
  if (S.exporting) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (S.tapIndex >= 0) tap();
    else togglePlay();
  } else if (e.code === 'Backspace' && S.tapIndex >= 0) {
    e.preventDefault();
    undoTap();
  }
});

// ------------------------------------------------------------------ Export
let job: ExportJob | null = null;
let lastUrl = '';
const exportBtn = $<HTMLButtonElement>('export-btn');

exportBtn.addEventListener('click', async () => {
  if (!S.audioBuffer || S.exporting || importsPending) return;
  clearTimeout(lyricsTimer);
  onLyricsText();
  const inClip = S.timed.filter(l => l.start < S.clipEnd && l.end > S.clipStart);
  const unsynced = !S.instrumental && S.lines.length > 0 && inClip.length === 0;
  if (unsynced && !confirm("Aucune parole calée dans cet extrait : elles n'apparaîtront pas dans la vidéo. Continuer ?")) return;

  const uncertain = !S.instrumental && S.lines.some(l => l.uncertain && l.start !== null && inClip.some(t => t.start === l.start));
  if (uncertain && !confirm('Certaines lignes de cet extrait ont un calage à vérifier. Exporter quand même ?')) return;
  audioEl.pause();
  S.exporting = true;
  updateTransport();
  resetVideoPreview();
  studioUi?.setBusy(true);
  clearTimeout(blurTimer);
  rebuildBlur();
  const f = { ...format() };
  const snapshot = renderState(f.width, f.height);
  const exportAudio = S.audioBuffer;
  const exportWeight = S.weight;
  const ambienceSettings = ambience.snapshot();
  const background = !ambienceSettings && S.video ? { source: S.video, speed: S.videoSpeed } : undefined;
  const generated = ambienceSettings ? { settings: ambienceSettings, image: S.image } : undefined;
  snapshot.showViz = ambienceSettings?.showViz ?? true;
  releaseAmbience();
  const backgroundControl = $<HTMLSelectElement>('background-mode');
  backgroundControl.disabled = true;
  exportCancelled = false;
  exportBtn.disabled = true;
  $('export-result').hidden = true;
  $('export-progress').hidden = false;
  $('export-cancel').hidden = false;
  const fill = $('export-fill');
  const status = $('export-status');
  status.classList.remove('error_text');
  fill.style.width = '0%';

  try {
    await ensureFonts();
  if (exportCancelled) throw new DOMException('Export annulé', 'AbortError');
  job = exportVideo(snapshot, exportAudio, (p) => {
    fill.style.width = `${Math.round(p.progress * 100)}%`;
    if (p.phase === 'prepare') status.textContent = 'Préparation de l’encodeur…';
    else if (p.phase === 'finalize') status.textContent = 'Finalisation du MP4…';
    else status.textContent = `Encodage ${Math.round(p.progress * 100)} %${p.eta !== undefined ? ` · reste ~${Math.ceil(p.eta)} s` : ''}`;
  }, exportWeight, background, generated);
    const blob = await job.promise;
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(blob);
    const name = `${slug(snapshot.title)}-${f.id}.mp4`;
    const video = $<HTMLVideoElement>('export-video');
    video.src = lastUrl;
    const link = $<HTMLAnchorElement>('download-link');
    link.href = lastUrl;
    link.download = name;
    const len = snapshot.clipEnd - snapshot.clipStart;
    $('export-info').textContent = `${f.width}×${f.height} · ${fmt(len)} · ${(blob.size / 1048576).toFixed(1)} Mo · H.264/AAC — prêt pour X`;

    const shareBtn = $<HTMLButtonElement>('share-btn');
    const file = new File([blob], name, { type: 'video/mp4' });
    const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    shareBtn.hidden = !canShare;
    shareBtn.onclick = () => navigator.share({ files: [file], title: snapshot.title }).catch(() => {});

    $('export-progress').hidden = true;
    $('export-result').hidden = false;
    studioUi?.exported();
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === 'AbortError';
    status.textContent = aborted ? 'Export annulé.' : `Échec de l’export : ${(e as Error).message}`;
    if (!aborted) {
      status.classList.add('error_text');
      console.error(e);
    }
  } finally {
    S.exporting = false;
    backgroundControl.disabled = false;
    sizeCanvas();
    studioUi?.setBusy(false);
    $('export-cancel').hidden = true;
    updateExportAvailability();
    job = null;
  }
});
let exportCancelled = false;
$('export-cancel').addEventListener('click', () => { exportCancelled = true; job?.cancel(); });

// ------------------------------------------------------------------ Init
async function ensureFonts() {
  await Promise.all([
    document.fonts.load(`650 64px ${FONT_DISPLAY}`),
    document.fonts.load(`700 46px ${FONT_DISPLAY}`),
    document.fonts.load(`500 36px ${FONT_DISPLAY}`),
    document.fonts.load(`600 21px ${FONT_UI}`),
    document.fonts.load(`500 19px ${FONT_UI}`),
  ]).catch(() => {});
}

function checkInterruptedSync() {
  let crashed = false;
  try {
    crashed = sessionStorage.getItem(ASR_FLAG) === '1';
    sessionStorage.removeItem(ASR_FLAG);
  } catch { /* ignore */ }
  if (crashed) {
    const status = $('auto-status');
    $('auto-progress').hidden = false;
    $('auto-cancel').hidden = true;
    $('auto-fill').style.width = '0%';
    status.classList.add('error_text');
    status.textContent = IS_MOBILE
      ? 'La page a redémarré pendant le calage auto : mémoire insuffisante sur ce téléphone. Réduis l’extrait (Début/Fin, ~30 s), réessaie, ou utilise un ordinateur / le calage au tap.'
      : 'La page a redémarré pendant le calage auto (mémoire insuffisante). Réduis l’extrait ou cale au tap.';
  }
}

function init() {
  loadPrefs();
  applyAccentCss();
  artistInput.value = S.artist;
  blurInput.value = String(S.blur);
  $('blur-out').textContent = String(S.blur);
  dimInput.value = String(Math.round(S.dim * 100));
  $('dim-out').textContent = `${dimInput.value} %`;
  colorA.value = S.colorA;
  colorB.value = S.colorB;
  bindToggle('kenburns-input', 'kenBurns');
  bindToggle('pulse-input', 'pulse');
  bindToggle('title-toggle', 'showTitle');
  bindToggle('progress-toggle', 'showProgress');
  bindToggle('karaoke-toggle', 'karaoke');
  bindToggle('premium-input', 'premium', () => applyClip(S.clipStart, S.premium ? duration() : S.clipStart + X_FREE_MAX));

  document.querySelectorAll<HTMLButtonElement>('#weight-group .segmented_item').forEach((b) =>
    b.addEventListener('click', () => {
      S.weight = b.dataset.value as Weight;
      savePrefs();
      updateWeightUi();
    }),
  );
  for (const id of ['kenburns-input', 'pulse-input']) $(id).addEventListener('change', updateWeightUi);
  setupDrop('audio', $<HTMLInputElement>('audio-input'), loadAudio);
  setupDrop('image', $<HTMLInputElement>('image-input'), loadVisual);
  renderViz();
  renderPalettes();
  renderFormats();
  refreshVisual();
  updateWeightUi();
  sizeCanvas();
  new ResizeObserver(sizeCanvas).observe(stage);
  void ensureFonts().then(invalidate);
  checkInterruptedSync();
  requestAnimationFrame(loop);
}

let studioUi: ReturnType<typeof setupStudio> | undefined;
studioUi = setupStudio({ state: S, audio: audioEl, canvas, invalidate, sizeCanvas, applyClip, updateClipBand, stopWorker });
$('clip-apply').addEventListener('click', () => {
  const start = parseTime(clipStartInput.value);
  const end = parseTime(clipEndInput.value);
  if (start === null || end === null || end <= start) {
    $('clip-notice').hidden = false;
    $('clip-notice').textContent = 'Indique une fin après le début, au format 0:30 ou en secondes.';
    return;
  }
  applyClip(start, end);
  audioEl.currentTime = S.clipStart;
});
init();

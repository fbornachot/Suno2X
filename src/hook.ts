import type { Analysis } from './analysis';

export interface StudioSettings {
  hookText: string;
  hookEffect: 'pulse' | 'echo' | 'pass';
  hookSize: number;
  hookY: number;
  hookRepeat: boolean;
  hookContrast: 'outline' | 'plate';
  focalX: number;
  focalY: number;
  lyricSize: number;
  lyricY: number;
  ending: 'fade' | 'loop';
}
export const DEFAULT_STUDIO: StudioSettings = {
  hookText: '', hookEffect: 'pass', hookSize: 100, hookY: 43,
  hookRepeat: false, hookContrast: 'outline', focalX: 50, focalY: 50,
  lyricSize: 100, lyricY: 50, ending: 'fade',
};

/** Deterministic, spaced energy accents; these are not beat detection. */
export function hookCues(analysis: Analysis | null, start: number, end: number): number[] {
  const cues = [start];
  if (!analysis) return cues;
  for (let i = Math.ceil((start + 5) * analysis.fps); i < Math.min(analysis.frameCount - 1, end * analysis.fps); i++) {
    const t = i / analysis.fps;
    if (t - cues[cues.length - 1] < 5 || t > end - 2) continue;
    if (analysis.bass[i] > 0.6 && analysis.bass[i] > analysis.bass[i - 1] && analysis.bass[i] >= analysis.bass[i + 1]) cues.push(t);
  }
  return cues;
}

export function hookAge(t: number, start: number, cues: number[], repeat: boolean): number | null {
  const candidates = repeat ? cues : [start];
  for (let i = candidates.length - 1; i >= 0; i--) {
    const age = t - candidates[i];
    if (age >= 0 && age < 2.6) return age;
  }
  return null;
}

export function readStudio(key: string): StudioSettings {
  const result = { ...DEFAULT_STUDIO };
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    for (const name of ['hookSize', 'hookY', 'focalX', 'focalY', 'lyricSize', 'lyricY'] as const) {
      const min = name.endsWith('Size') ? 60 : name.startsWith('focal') ? 0 : 20;
      const max = name.endsWith('Size') ? 150 : name.startsWith('focal') ? 100 : 80;
      if (Number.isFinite(saved[name])) result[name] = Math.max(min, Math.min(max, saved[name]));
    }
    if (typeof saved.hookText === 'string') result.hookText = saved.hookText.slice(0, 80);
    if (['pulse', 'echo', 'pass'].includes(saved.hookEffect)) result.hookEffect = saved.hookEffect;
    if (['outline', 'plate'].includes(saved.hookContrast)) result.hookContrast = saved.hookContrast;
    if (['fade', 'loop'].includes(saved.ending)) result.ending = saved.ending;
    result.hookRepeat = saved.hookRepeat === true;
  } catch { /* optional local storage */ }
  return result;
}

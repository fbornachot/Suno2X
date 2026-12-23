import type { LyricLine } from './lyrics';
import type { AlignedLine } from './align';

export type TimingScope = 'line' | 'following' | 'all';
const GAP = 0.01;

/** Shift a block by one common delta, preserving spacing and neighbouring anchors. */
export function shiftTiming(lines: LyricLine[], selected: number, scope: TimingScope, delta: number, duration: number): LyricLine[] {
  const ids = lines.map((_, i) => i).filter(i => (scope === 'all' || i === selected || (scope === 'following' && i > selected)) && lines[i].start !== null);
  if (!ids.length || !Number.isFinite(delta)) return lines;
  const first = ids[0], last = ids[ids.length - 1];
  const prev = lines.slice(0, first).reverse().find(l => l.start !== null)?.start;
  const next = lines.slice(last + 1).find(l => l.start !== null)?.start;
  const lower = (prev == null ? 0 : prev + GAP) - lines[first].start!;
  const upper = (next == null ? Math.max(0, duration - GAP) : next - GAP) - lines[last].start!;
  if (lower > upper) return lines;
  const applied = Math.min(upper, Math.max(lower, delta));
  const set = new Set(ids);
  return lines.map((l, i) => set.has(i) ? { ...l, start: +(l.start! + applied).toFixed(3) } : { ...l });
}

export function setTiming(lines: LyricLine[], index: number, value: number | null, duration: number): LyricLine[] | null {
  if (index < 0 || index >= lines.length) return null;
  if (value !== null) {
    const prev = lines.slice(0, index).reverse().find(l => l.start !== null)?.start;
    const next = lines.slice(index + 1).find(l => l.start !== null)?.start;
    if (!Number.isFinite(value) || value < 0 || value >= duration || (prev != null && value <= prev) || (next != null && value >= next)) return null;
  }
  return lines.map((l, i) => i === index ? { ...l, start: value, uncertain: false } : { ...l });
}

/** On a second pass, do not match repeated choruses outside the selected audio interval. */
export function alignmentTargets(lines: LyricLine[], from: number, to: number): number[] {
  return lines.map((_, i) => i).filter(i => {
    const t = lines[i].start;
    if (t !== null) return t >= from && t < to;
    const prev = lines.slice(0, i).reverse().find(l => l.start !== null)?.start;
    const next = lines.slice(i + 1).find(l => l.start !== null)?.start;
    return (prev == null || prev < to) && (next == null || next >= from);
  });
}

/** Replace only the targeted pass. Missing matches are cleared, not mixed with stale times. */
export function mergeAlignment(lines: LyricLine[], targets: number[], aligned: AlignedLine[], from: number, to: number): LyricLine[] {
  const out = lines.map(l => ({ ...l }));
  const targetSet = new Set(targets);
  for (const i of targets) out[i] = { ...out[i], start: null, uncertain: false };
  for (let k = 0; k < targets.length; k++) {
    const i = targets[k], result = aligned[k];
    if (!result || result.start === null || !Number.isFinite(result.start)) continue;
    const t = +Math.max(from, result.start).toFixed(2);
    const prev = out.slice(0, i).reverse().find(l => l.start !== null)?.start;
    const next = out.slice(i + 1).find((l, j) => !targetSet.has(i + 1 + j) && l.start !== null)?.start;
    if (t >= to || (prev != null && t <= prev) || (next != null && t >= next)) continue;
    out[i] = { ...out[i], start: t, uncertain: result.confidence < 0.34 };
  }
  return out;
}

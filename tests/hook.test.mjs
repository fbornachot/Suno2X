import test from 'node:test';
import assert from 'node:assert/strict';
import { hookAge, hookCues, readStudio } from '../src/hook.ts';

test('hook begins on the first exported frame, including a nonzero excerpt', () => {
  assert.equal(hookAge(30, 30, [30, 36], false), 0);
  assert.equal(hookAge(29.99, 30, [30], false), null);
  assert.equal(hookAge(32.6, 30, [30], false), null);
  assert.equal(hookAge(36.2, 30, [30, 36], false), null);
  assert.ok(Math.abs(hookAge(36.2, 30, [30, 36], true) - 0.2) < 1e-9);
});

test('energy reminders are deterministic, spaced, and contained in the excerpt', () => {
  const bass = new Float32Array(600);
  for (const second of [2, 6, 7, 12, 19]) bass[second * 30] = 0.9;
  const a = { bass, fps: 30, frameCount: 600 };
  assert.deepEqual(hookCues(a, 0, 20), [0, 6, 12]);
  assert.deepEqual(hookCues(a, 5, 20), [5, 12]);
  assert.deepEqual(hookCues(null, 30, 60), [30]);
});

test('stored settings tolerate malformed data and bound rendering parameters', () => {
  globalThis.localStorage = { getItem: () => '{broken' };
  assert.equal(readStudio('song').hookText, '');
  globalThis.localStorage = { getItem: () => JSON.stringify({hookSize: 999, hookY: -10, hookEffect: 'invalid', hookText: 'A'.repeat(200), ending: 'loop'}) };
  const settings = readStudio('song');
  assert.equal(settings.hookSize, 150);
  assert.equal(settings.hookY, 20);
  assert.equal(settings.hookEffect, 'pass');
  assert.equal(settings.hookText.length, 80);
  assert.equal(settings.ending, 'loop');
});

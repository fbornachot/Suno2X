import test from 'node:test';
import assert from 'node:assert/strict';
import { loopTimestamp } from '../src/background-video.ts';

test('a video loops from its first valid timestamp at the chosen speed', () => {
  const start = 0.125;
  assert.equal(loopTimestamp(-0.2, 1.5, start, 1.5), start);
  assert.equal(loopTimestamp(0.5, 1.5, start, 1.5), 0.875);
  assert.equal(loopTimestamp(1, 1.5, start, 1.5), start);
  assert.equal(loopTimestamp(2.5, 1.5, start, 1.5), 0.875);
  assert.equal(loopTimestamp(3 * 0.1, 1, start, 0.1), start);
  assert.equal(loopTimestamp(0.3, 1, start, 0.1), start);
});

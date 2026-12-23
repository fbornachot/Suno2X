import test from 'node:test';
import assert from 'node:assert/strict';
import { alignmentTargets, mergeAlignment, setTiming, shiftTiming } from '../src/timing.ts';
import { alignLines } from '../src/align.ts';
import { parseTime, formatTime, toTimed } from '../src/lyrics.ts';
const lines = (...times) => times.map((start, id) => ({id, text: `Line ${id}`, start}));

test('shift from selected line preserves earlier lines and spacing', () => {
  const input = lines(1,4,8,null,10);
  assert.deepEqual(shiftTiming(input,1,'following',-0.7,12).map(l=>l.start),[1,3.3,7.3,null,9.3]);
  assert.deepEqual(input.map(l=>l.start),[1,4,8,null,10]);
});
test('one shared delta prevents collapsed or crossed timestamps', () => {
  assert.deepEqual(shiftTiming(lines(1,4,8),0,'all',-5,12).map(l=>l.start),[0,3,7]);
  assert.equal(shiftTiming(lines(1,4,8),1,'line',20,12)[1].start,7.99);
  assert.equal(setTiming(lines(1,4,8),1,9,12),null);
  assert.equal(setTiming(lines(1,4,8),1,-1,12),null);
});
test('second pass on repeated chorus preserves other occurrences', () => {
  const input = lines(2,5,32,35,62,65).map((l,i)=>({...l,text:i%2?'Take the rhythm home':'Pass it on now'}));
  const targets = alignmentTargets(input,30,40);
  assert.deepEqual(targets,[2,3]);
  const words = ['Pass','it','on','now','Take','the','rhythm','home'].map((text,i)=>({text,start:31+i*.6,end:31.5+i*.6}));
  const aligned = alignLines(targets.map(i=>input[i].text),words,70,true);
  const result = mergeAlignment(input,targets,aligned,30,40);
  assert.deepEqual(result.filter((_,i)=>!targets.includes(i)),input.filter((_,i)=>!targets.includes(i)));
  assert.equal(result[2].start,31);
  assert.equal(result[3].start,33.4);
});
test('replacement clears stale unmatched target times and bounds extrapolation', () => {
  const result = mergeAlignment(lines(2,32,35,50),[1,2],[{start:29.5,confidence:1},{start:null,confidence:0}],30,40);
  assert.deepEqual(result.map(l=>l.start),[2,30,null,50]);
});
test('untimed lines between anchors remain eligible', () => {
  assert.deepEqual(alignmentTargets(lines(2,null,32,null,50,null),30,40),[1,2,3]);
});
test('interpolated times are marked uncertain', () => {
  const words = ['we','go','home','we','stay','here'].map((text,i)=>({text,start:i<3?1+i*.2:5+(i-3)*.2,end:i<3?1.2+i*.2:5.2+(i-3)*.2}));
  const result=alignLines(['we go home','unexpected missing phrase','we stay here'],words,10,true);
  assert.ok(result[1].start>1 && result[1].start<5);
  assert.equal(result[1].confidence,0);
});
test('strict timestamps, minute rounding and bounded display', () => {
  for(const invalid of ['12abc','-1','1:70','Infinity','NaN','1:20x']) assert.equal(parseTime(invalid),null);
  assert.equal(parseTime('1:23,5'),83.5);
  assert.equal(parseTime('83.5'),83.5);
  assert.equal(formatTime(59.999),'01:00.00');
  assert.deepEqual(toTimed(lines(-1,1,9,12,NaN),10).map(l=>[l.start,l.end]),[[1,9],[9,10]]);
});

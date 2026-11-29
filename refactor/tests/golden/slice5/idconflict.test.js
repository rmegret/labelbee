// annotation/IdConflict.js (ADR 0022): what an ID change does under each policy, on the real events store.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const JS_DIR = path.resolve(__dirname, '../../../../labelbee/static/labelbee/js');
const load = () => import(pathToFileURL(path.join(JS_DIR, 'annotation/IdConflict.js')).href);

test('firstFreeId: the smallest unused integer, ids compared as strings', async () => {
  const C = await load();
  assert.equal(C.firstFreeId([]), '0');
  assert.equal(C.firstFreeId(['0', 1, '3', 'F2']), '2');
});

test('planIdChange: no question when the id is the same, free, or the old id is not on the frame', async () => {
  const C = await load();
  for (const policy of C.ID_POLICIES) {
    assert.equal(C.planIdChange(['1', '2'], '1', '1', policy).kind, 'unchanged');
    assert.equal(C.planIdChange(['1', '2'], '7', '2', policy).kind, 'unchanged');
    assert.equal(C.planIdChange(['1', '2'], 1, '9', policy).kind, 'free');
  }
});

test('planIdChange: a taken id follows the policy, an unknown policy refuses', async () => {
  const C = await load();
  assert.equal(C.planIdChange(['1', '2'], 1, '2', 'safe').kind, 'refuse');
  assert.equal(C.planIdChange(['1', '2'], 1, '2', 'swap').kind, 'swap');
  assert.equal(C.planIdChange(['1', '2'], 1, '2', 'typo').kind, 'refuse');
  assert.deepEqual(C.planIdChange(['0', '1', '2'], 1, '2', 'replace'), { kind: 'replace', oldId: '1', newId: '2', displacedId: '3' });
});

test('applyIdChange: swap exchanges, replace keeps both observations, refuse writes nothing', async () => {
  const C = await load();
  const run = (policy) => {
    const frames = { 1: { ID: '1', n: 'a' }, 2: { ID: '2', n: 'b' } };
    const log = [];
    const events = { // the two commands used, with the rules of Events.rename
      batch: (fn) => fn(),
      rename: (f, from, to, force) => {
        log.push([from, to, force]);
        if (frames[to] && !force) return false;
        const other = frames[to];
        frames[to] = frames[from]; frames[to].ID = to;
        if (other && force === 'swap') { frames[from] = other; other.ID = from; } else delete frames[from];
        return true;
      },
    };
    const done = C.applyIdChange(events, 0, C.planIdChange(Object.keys(frames), '1', '2', policy));
    return { done, now: Object.fromEntries(Object.values(frames).map((o) => [o.ID, o.n])), log };
  };
  assert.deepEqual(run('safe'), { done: false, now: { 1: 'a', 2: 'b' }, log: [] });
  assert.deepEqual(run('swap').now, { 1: 'b', 2: 'a' });
  assert.deepEqual(run('replace'), { done: true, now: { 0: 'b', 2: 'a' }, log: [['2', '0', false], ['1', '2', false]] });
});

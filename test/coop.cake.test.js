// A Sweetheart Cake shared on the bench (owner request 2026-12-02): both farmers seated on one two-seat bench, either
// of them shares a cake from the Barn; +1 Heart each, once a farm day per farmer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERR } from '../shared/net/protocol.js';
import { COOP } from '../shared/content/index.js';
import { feedRows } from '../shared/rules/feed.js';
import { cakeCode } from '../shared/rules/actions/coop.js';
import { farmAt, put, give, runDue, act, actOk, evs, valid, T0, DAY } from './helpers/rules-goals.js';
import { describe, verbsFor } from '../public/js/game/targets.js';

const CAKE = COOP.cake.item;

function seatedPair() {
  const s = farmAt(10);
  runDue(s, T0);
  const bench = put(s, 'sunset_bench');
  actOk(s, 'sit', { id: bench }, { pid: 'p1', now: T0 });
  actOk(s, 'sit', { id: bench }, { pid: 'p2', now: T0 + 1000 });
  return { s, bench };
}

test('shareCake: both on the bench with a cake in the Barn: one cake eaten, a Heart each, a feed line', () => {
  const { s, bench } = seatedPair();
  give(s, CAKE, 2);
  const h1 = s.players.p1.hearts ?? 0;
  const h2 = s.players.p2.hearts ?? 0;
  const r = actOk(s, 'shareCake', { id: bench }, { pid: 'p2', now: T0 + 2000 });
  const ev = evs(r, 'cakeShared')[0];
  assert.ok(ev, 'a cakeShared event');
  assert.deepEqual([ev.id, ev.a, ev.b], [bench, 'p2', 'p1']);
  assert.equal(s.farm.inventory[CAKE], 1, 'one cake eaten');
  assert.equal(s.players.p1.hearts, h1 + COOP.cake.hearts);
  assert.equal(s.players.p2.hearts, h2 + COOP.cake.hearts);
  assert.ok(feedRows(s).some(([, row]) => row.k === 'cake' && row.a === 'p2' && row.b === 'p1'));
  valid(s);
  // once a farm day, for either of them
  assert.equal(act(s, 'shareCake', { id: bench }, { pid: 'p1', now: T0 + 3000 }).code, ERR.ALREADY_DONE);
  assert.equal(act(s, 'shareCake', { id: bench }, { pid: 'p2', now: T0 + 3000 }).code, ERR.ALREADY_DONE);
  // the next day: again
  actOk(s, 'shareCake', { id: bench }, { pid: 'p1', now: T0 + DAY + 1000 });
  assert.equal(s.farm.inventory[CAKE] ?? 0, 0);
});

test('shareCake: refused alone on the bench, without a cake, or for someone not seated there', () => {
  const s = farmAt(10);
  runDue(s, T0);
  const bench = put(s, 'sunset_bench');
  give(s, CAKE, 1);
  assert.equal(act(s, 'shareCake', { id: bench }, { pid: 'p1', now: T0 }).code, ERR.NOT_READY, 'not seated');
  actOk(s, 'sit', { id: bench }, { pid: 'p1', now: T0 });
  assert.equal(act(s, 'shareCake', { id: bench }, { pid: 'p1', now: T0 + 1 }).code, ERR.NOT_READY, 'alone');
  actOk(s, 'sit', { id: bench }, { pid: 'p2', now: T0 + 2 });
  s.farm.inventory[CAKE] = 0;
  assert.equal(cakeCode(s, 'p1', bench, T0 + 3), ERR.NO_ITEMS);
  assert.equal(act(s, 'shareCake', { id: 'home.0.0' }, { pid: 'p1', now: T0 + 3 }).code, ERR.BAD_ARGS, 'not a bench');
});

test('the bench offers the cake first to a seated farmer, then standing up as before', () => {
  const { s, bench } = seatedPair();
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 2000, 'p1')), ['stand'], 'no cake in the Barn');
  give(s, CAKE, 1);
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 2000, 'p1')), ['cake', 'stand']);
  actOk(s, 'shareCake', { id: bench }, { pid: 'p1', now: T0 + 2000 });
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 3000, 'p1')), ['stand'], 'eaten today');
});

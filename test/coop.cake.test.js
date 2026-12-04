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
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 2000, 'p1')), ['cuddle', 'stand'], 'no cake in the Barn');
  give(s, CAKE, 1);
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 2000, 'p1')), ['cake', 'cuddle', 'stand']);
  actOk(s, 'shareCake', { id: bench }, { pid: 'p1', now: T0 + 2000 });
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 3000, 'p1')), ['cuddle', 'stand'], 'eaten today');
});

// ---- more sweet things to do together (owner request 2026-12-02): hug, kiss, slow dance; stargazing on the bench ----
import { setSkyProbe } from '../public/js/game/sky-probe.js';

const near = (other, d = 10) => ({ avatar: { [other]: d }, online: ['p1', 'p2'] });

test('moment: both choose the same one within 4 s side by side: it happens, a Heart each for the first of the day', () => {
  const s = farmAt(4);
  runDue(s, T0);
  const h1 = s.players.p1.hearts ?? 0;
  const h2 = s.players.p2.hearts ?? 0;
  const w = actOk(s, 'moment', { kind: 'hug' }, { pid: 'p1', now: T0 });
  assert.equal(evs(w, 'momentWait')[0].kind, 'hug');
  const r = actOk(s, 'moment', { kind: 'hug' }, { pid: 'p2', now: T0 + 2000, ext: near('p1') });
  const ev = evs(r, 'moment')[0];
  assert.deepEqual([ev.kind, ev.a, ev.b, ev.hearts], ['hug', 'p1', 'p2', COOP.moments.hearts]);
  assert.equal(s.players.p1.hearts, h1 + 1);
  assert.equal(s.players.p2.hearts, h2 + 1);
  assert.ok(feedRows(s).some(([, row]) => row.k === 'moment' && row.m === 'hug'));
  valid(s);
  // another hug the same day: still a hug, no more Hearts and no new feed line
  const n = s.farm.feed.n;
  actOk(s, 'moment', { kind: 'hug' }, { pid: 'p2', now: T0 + 10_000 });
  const again = actOk(s, 'moment', { kind: 'hug' }, { pid: 'p1', now: T0 + 11_000, ext: near('p2') });
  assert.equal(evs(again, 'moment')[0].hearts, 0);
  assert.equal(s.players.p1.hearts, h1 + 1);
  assert.equal(s.farm.feed.n, n);
  // a kiss is its own first of the day
  actOk(s, 'moment', { kind: 'kiss' }, { pid: 'p1', now: T0 + 20_000 });
  actOk(s, 'moment', { kind: 'kiss' }, { pid: 'p2', now: T0 + 21_000, ext: near('p1') });
  assert.equal(s.players.p1.hearts, h1 + 2);
});

test('moment: a different choice, too late or too far apart only waits; a kind outside the list is refused', () => {
  const s = farmAt(4);
  runDue(s, T0);
  actOk(s, 'moment', { kind: 'hug' }, { pid: 'p1', now: T0 });
  let r = actOk(s, 'moment', { kind: 'kiss' }, { pid: 'p2', now: T0 + 500, ext: near('p1') });
  assert.equal(evs(r, 'moment').length, 0, 'a kiss does not answer a hug');
  r = actOk(s, 'moment', { kind: 'kiss' }, { pid: 'p1', now: T0 + 500 + COOP.moments.windowMs + 1, ext: near('p2') });
  assert.equal(evs(r, 'moment').length, 0, 'too late');
  r = actOk(s, 'moment', { kind: 'kiss' }, { pid: 'p2', now: T0 + 6000, ext: near('p1', 50) });
  assert.equal(evs(r, 'moment').length, 0, 'too far apart');
  assert.equal(act(s, 'moment', { kind: 'wink' }, { pid: 'p1', now: T0 + 7000 }).code, ERR.BAD_ARGS);
  valid(s);
});

test('stargaze: both on the bench, once a farm day each; the bench offers it only under a dark sky', () => {
  const { s, bench } = seatedPair();
  setSkyProbe(() => 0);
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 2000, 'p1')), ['cuddle', 'stand'], 'daylight: not offered');
  setSkyProbe(() => 1);
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 2000, 'p1')), ['stargaze', 'cuddle', 'stand']);
  const r = actOk(s, 'stargaze', { id: bench }, { pid: 'p1', now: T0 + 2000 });
  assert.deepEqual([evs(r, 'stargazed')[0].a, evs(r, 'stargazed')[0].b], ['p1', 'p2']);
  assert.equal(act(s, 'stargaze', { id: bench }, { pid: 'p2', now: T0 + 3000 }).code, ERR.ALREADY_DONE);
  assert.deepEqual(verbsFor('hand', describe(s, bench, T0 + 3000, 'p1')), ['cuddle', 'stand']);
  valid(s);
  setSkyProbe(() => 0);
});

// ---- more intimate moments (2026-12-03): smooch, hold hands, massage, cuddle, goodnight, a candlelit date ----
import { dateDish } from '../shared/rules/actions/coop.js';

test('smooch / hold_hands / massage are moments; holding hands joins the two for a while', () => {
  const s = farmAt(4);
  runDue(s, T0);
  for (const [i, kind] of ['smooch', 'hold_hands', 'massage'].entries()) {
    const t = T0 + i * 60_000;
    actOk(s, 'moment', { kind }, { pid: 'p1', now: t });
    const r = actOk(s, 'moment', { kind }, { pid: 'p2', now: t + 1000, ext: near('p1') });
    assert.equal(evs(r, 'moment')[0].kind, kind);
  }
  assert.deepEqual([s.farm.coop.hands.a, s.farm.coop.hands.b], ['p1', 'p2']);
  assert.equal(s.farm.coop.hands.until, T0 + 60_000 + 1000 + COOP.moments.handsMs);
  valid(s);
});

test('cuddle: both on the bench, a Heart each once a day', () => {
  const { s, bench } = seatedPair();
  const h = s.players.p2.hearts ?? 0;
  const r = actOk(s, 'cuddle', { id: bench }, { pid: 'p1', now: T0 + 2000 });
  assert.equal(evs(r, 'moment')[0].kind, 'cuddle');
  assert.equal(s.players.p2.hearts, h + 1);
  assert.equal(act(s, 'cuddle', { id: bench }, { pid: 'p2', now: T0 + 3000 }).code, ERR.ALREADY_DONE);
  valid(s);
});

const house = (s) => Object.keys(s.farm.objects).find((k) => s.farm.objects[k].def === 'farmhouse');
const at = (d) => ({ near: d, avatar: { p1: 10, p2: 10 }, online: ['p1', 'p2'] });

test('goodnight: both at the farmhouse within 30 s: a Spark and a Heart each, once a day; too far is refused', () => {
  const s = farmAt(4);
  runDue(s, T0);
  const id = house(s);
  assert.ok(id, 'a farmhouse');
  assert.equal(act(s, 'homeMoment', { kind: 'goodnight', id }, { pid: 'p1', now: T0, ext: at(200) }).code, ERR.TOO_FAR);
  const w = actOk(s, 'homeMoment', { kind: 'goodnight', id }, { pid: 'p1', now: T0, ext: at(10) });
  assert.equal(evs(w, 'momentWait')[0].kind, 'goodnight');
  const r = actOk(s, 'homeMoment', { kind: 'goodnight', id }, { pid: 'p2', now: T0 + 20_000, ext: at(0) });
  const ev = evs(r, 'homeMoment')[0];
  assert.deepEqual([ev.kind, ev.a, ev.b], ['goodnight', 'p1', 'p2']);
  for (const pid of ['p1', 'p2']) assert.equal(s.players[pid].spark, T0 + 20_000 + COOP.home.goodnight.sparkMs);
  assert.equal(act(s, 'homeMoment', { kind: 'goodnight', id }, { pid: 'p1', now: T0 + 60_000, ext: at(0) }).code, ERR.ALREADY_DONE);
  valid(s);
});

test('bedroom moments work on a level-one farm after both farmers accept', () => {
  const s = farmAt(1);
  runDue(s, T0);
  const id = house(s);
  const together = { ...at(0), bedroom: ['p1', 'p2'] };
  const alone = { ...at(0), bedroom: ['p1'] };
  const cuddle = { kind: 'bed_cuddle', id };
  const outside = { ...at(0), bedroom: ['p2'] };
  // asking needs me in the bedroom; the partner may still be out on the farm (their "yes" walks them in: 2026-12-04)
  assert.equal(act(s, 'homeMoment', cuddle, { pid: 'p1', now: T0, ext: outside }).code, ERR.NOT_READY);
  const waiting = actOk(s, 'homeMoment', cuddle, { pid: 'p1', now: T0, ext: alone });
  assert.equal(evs(waiting, 'homeMoment').length, 0);
  // saying yes needs the two of us there
  assert.equal(act(s, 'homeMoment', cuddle, { pid: 'p2', now: T0 + 1000, ext: alone }).code, ERR.NOT_READY);
  const h1 = s.players.p1.hearts ?? 0;
  const accepted = actOk(s, 'homeMoment', cuddle, { pid: 'p2', now: T0 + 2000, ext: together });
  assert.deepEqual(evs(accepted, 'homeMoment').map((event) => [event.kind, event.a, event.b, event.hearts]),
    [['bed_cuddle', 'p1', 'p2', 1]]);
  assert.equal(s.players.p1.hearts, h1 + 1, 'the first cuddle of the day warms the love level');
  const kiss = { kind: 'bed_kiss', id };
  const first = actOk(s, 'homeMoment', kiss, { pid: 'p2', now: T0 + 3000, ext: together });
  assert.equal(evs(first, 'homeMoment').length, 0);
  const second = actOk(s, 'homeMoment', kiss, { pid: 'p1', now: T0 + 4000, ext: together });
  assert.equal(evs(second, 'homeMoment')[0].kind, 'bed_kiss');
  // endless: a second cuddle the same day still plays, without more Hearts
  actOk(s, 'homeMoment', cuddle, { pid: 'p2', now: T0 + 5000, ext: together });
  const again = actOk(s, 'homeMoment', cuddle, { pid: 'p1', now: T0 + 6000, ext: together });
  assert.deepEqual(evs(again, 'homeMoment').map((event) => [event.kind, event.hearts]), [['bed_cuddle', 0]]);
  // the night together: 3 Hearts each and well rested (the goodnight Spark)
  const night = { kind: 'bed_night', id };
  const h2 = s.players.p2.hearts ?? 0;
  actOk(s, 'homeMoment', night, { pid: 'p1', now: T0 + 7000, ext: together });
  const slept = actOk(s, 'homeMoment', night, { pid: 'p2', now: T0 + 8000, ext: together });
  assert.equal(evs(slept, 'homeMoment')[0].hearts, COOP.home.bedHearts.bed_night);
  assert.equal(s.players.p2.hearts, h2 + COOP.home.bedHearts.bed_night);
  assert.ok(s.players.p1.spark >= T0 + 8000 + COOP.home.bedNight.sparkMs - 1);
  for (const kind of COOP.home.bedroom) assert.ok(COOP.home.kinds.includes(kind), `${kind} is a home moment`);
  valid(s);
});

test('date: a candlelit dinner serves one dish from the Barn, 2 Hearts each; no dish, no date', () => {
  const s = farmAt(4);
  runDue(s, T0);
  const id = house(s);
  for (const it of COOP.home.date.dishes) { delete s.farm.inventory[it]; delete s.farm.overflow[it]; }
  assert.equal(act(s, 'homeMoment', { kind: 'date', id }, { pid: 'p1', now: T0, ext: at(0) }).code, ERR.NO_ITEMS);
  give(s, 'pizza', 1);
  assert.equal(dateDish(s), 'pizza');
  const h = s.players.p1.hearts ?? 0;
  actOk(s, 'homeMoment', { kind: 'date', id }, { pid: 'p1', now: T0, ext: at(0) });
  const r = actOk(s, 'homeMoment', { kind: 'date', id }, { pid: 'p2', now: T0 + 5000, ext: at(0) });
  assert.equal(evs(r, 'homeMoment')[0].dish, 'pizza');
  assert.equal(s.farm.inventory.pizza ?? 0, 0, 'the pizza was eaten');
  assert.equal(s.players.p1.hearts, h + COOP.home.date.hearts);
  valid(s);
});

// ---- love letters, piggyback, feeding each other, love level, anniversaries (2026-12-03) ----
import { loveLevel, anniversaryOf, feedFruit } from '../shared/rules/actions/coop.js';

test('love letters: sealed for the partner, opened once, a Heart each for the first a day', () => {
  const s = farmAt(4);
  runDue(s, T0);
  const h1 = s.players.p1.hearts ?? 0;
  actOk(s, 'loveLetter', { text: 'Meet me by the pond tonight ♥' }, { pid: 'p1', now: T0 });
  assert.equal(s.farm.coop.letters.p2.text, 'Meet me by the pond tonight ♥');
  assert.equal(act(s, 'readLetter', {}, { pid: 'p1', now: T0 + 1 }).code, ERR.NOT_FOUND, 'nothing waits for the writer');
  const r = actOk(s, 'readLetter', {}, { pid: 'p2', now: T0 + 1000 });
  assert.equal(evs(r, 'letterRead')[0].from, 'p1');
  assert.equal(s.farm.coop.letters.p2, undefined);
  assert.equal(s.players.p1.hearts, h1 + COOP.letters.hearts);
  assert.equal(act(s, 'loveLetter', { text: '   ' }, { pid: 'p1', now: T0 + 2000 }).code, ERR.BAD_ARGS);
  for (let i = 1; i < COOP.letters.perDay; i++) actOk(s, 'loveLetter', { text: `again ${i}` }, { pid: 'p1', now: T0 + 3000 + i });
  assert.equal(act(s, 'loveLetter', { text: 'too many' }, { pid: 'p1', now: T0 + 9000 }).code, ERR.CAP);
  valid(s);
});

test('piggyback: the one who asked rides the other; either ends it', () => {
  const s = farmAt(4);
  runDue(s, T0);
  actOk(s, 'moment', { kind: 'piggyback' }, { pid: 'p2', now: T0 });
  actOk(s, 'moment', { kind: 'piggyback' }, { pid: 'p1', now: T0 + 1000, ext: near('p2') });
  assert.deepEqual([s.farm.coop.carry.by, s.farm.coop.carry.rider], ['p1', 'p2']);
  valid(s);
  actOk(s, 'carryEnd', {}, { pid: 'p2', now: T0 + 5000 });
  assert.equal(s.farm.coop.carry, null);
  assert.equal(act(s, 'carryEnd', {}, { pid: 'p1', now: T0 + 6000 }).code, ERR.ALREADY_DONE);
});

test('feeding each other uses one fruit from the Barn; none, no feeding', () => {
  const s = farmAt(4);
  runDue(s, T0);
  for (const it of COOP.moments.fruits) { delete s.farm.inventory[it]; delete s.farm.overflow[it]; }
  assert.equal(act(s, 'moment', { kind: 'feed' }, { pid: 'p1', now: T0 }).code, ERR.NO_ITEMS);
  give(s, 'cherry', 2);
  assert.equal(feedFruit(s), 'cherry');
  actOk(s, 'moment', { kind: 'feed' }, { pid: 'p1', now: T0 });
  const r = actOk(s, 'moment', { kind: 'feed' }, { pid: 'p2', now: T0 + 500, ext: near('p1') });
  assert.equal(evs(r, 'moment')[0].item, 'cherry');
  assert.equal(s.farm.inventory.cherry, 1);
  valid(s);
});

test('love level climbs with both farmers\' Hearts; anniversaries every 30 and 365 farm days', () => {
  const s = farmAt(4);
  s.players.p1.hearts = 7; s.players.p2.hearts = 5;
  assert.deepEqual(loveLevel(s), { hearts: 12, level: 2, from: 10, next: 30 });
  const born = s.meta.createdAt;
  assert.equal(anniversaryOf(s, born).today, null);
  assert.deepEqual(anniversaryOf(s, born + 30 * DAY).today, { kind: 'month', n: 1 });
  assert.deepEqual(anniversaryOf(s, born + 365 * DAY).today, { kind: 'year', n: 1 });
  const id = house(s);
  runDue(s, born + 30 * DAY);
  assert.equal(act(s, 'homeMoment', { kind: 'anniversary', id }, { pid: 'p1', now: born + 31 * DAY, ext: at(0) }).code, ERR.NOT_READY);
  const t = born + 30 * DAY + 3600_000;
  const h = s.players.p1.hearts;
  actOk(s, 'homeMoment', { kind: 'anniversary', id }, { pid: 'p1', now: t, ext: at(0) });
  const r = actOk(s, 'homeMoment', { kind: 'anniversary', id }, { pid: 'p2', now: t + 5000, ext: at(0) });
  assert.deepEqual([evs(r, 'homeMoment')[0].ann, evs(r, 'homeMoment')[0].n], ['month', 1]);
  assert.equal(s.players.p1.hearts, h + COOP.anniversary.month.hearts);
  valid(s);
});

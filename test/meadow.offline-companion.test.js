import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCompanionMoments, nearbyWaterTarget } from '../public/js/ui/companion.js';

const now = 1_000_000;
const pose = { x: 10, z: 10 };
const plot = (x, options = {}) => ({
  def: 'plot', x, z: 10, crop: { def: 'tomato', readyAt: now + 400_000, ...options },
});

test('companion assist chooses the nearest eligible plant and skips partner tends, giants and distant plants', () => {
  const state = { farm: { objects: {
    watered: plot(10, { water: 'p2' }),
    giant: plot(11, { giant: 'giant' }),
    ripe: plot(9, { readyAt: now }),
    quick: plot(8, { def: 'wheat' }),
    far: plot(17),
    dry: plot(12),
    tree: { def: 'apple_tree', x: 13, z: 10, readyAt: now + 400_000 },
  } } };
  assert.equal(nearbyWaterTarget(state, 'p1', pose, now).id, 'dry');
  delete state.farm.objects.dry;
  assert.equal(nearbyWaterTarget(state, 'p1', pose, now).id, 'tree');
  delete state.farm.objects.tree;
  assert.equal(nearbyWaterTarget(state, 'p1', pose, now), null);
});

test('assisted watering waits for arrival, rechecks the plant and stops when the other player returns', () => {
  const calls = [];
  let arrived;
  let online = false;
  const store = {
    pid: 'p1', ready: true, now: () => now,
    state: { players: {}, farm: { objects: { dry: plot(11) } } },
    act(type, args) { calls.push({ pid: this.pid, type, args }); return { ok: true }; },
  };
  const companion = createCompanionMoments({
    store,
    view: { partner: {
      pose: () => pose,
      isOnline: () => online,
      moment(pid, kind, opts) {
        assert.equal(pid, 'p2');
        assert.equal(kind, 'work');
        arrived = opts.onArrival;
        return true;
      },
    } },
    controller: {},
    ui: { toast() {} },
  });
  companion.run('work');
  assert.deepEqual(calls, []);
  online = true;
  assert.equal(arrived(true), false);
  assert.deepEqual(calls, []);
  online = false;
  companion.run('work');
  store.state.farm.objects.dry.crop.water = 'p2';
  assert.equal(arrived(true), false);
  assert.deepEqual(calls, []);
  delete store.state.farm.objects.dry.crop.water;
  companion.run('work');
  arrived(true);
  assert.deepEqual(calls, [{ pid: 'p1', type: 'water', args: { id: 'dry' } }]);
});

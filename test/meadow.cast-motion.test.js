import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bedroomPose, castMotion, GESTURE_TIME, BEDROOM_GESTURE, BEDROOM_LYING } from '../public/js/render/cast-motion.js';
import en from '../public/js/i18n/en/moments.js';
import pl from '../public/js/i18n/pl/moments.js';

test('idle bends both arms down and locomotion alternates left and right strides', () => {
  const idle = castMotion(0, 0);
  const walk = castMotion(Math.PI / 20, 2);
  const run = castMotion(Math.PI / 20, 4);
  assert.ok(idle.limbs.slice(0, 4).every(([, y]) => y < -.5));
  assert.ok(walk.limbs[4][2] > 0 && walk.limbs[6][2] < 0);
  assert.ok(run.limbs[4][2] > walk.limbs[4][2]);
});

test('work, gestures and special activities produce distinct poses and settle back to idle', () => {
  const idle = castMotion(0, 0);
  for (const [gesture, duration] of Object.entries(GESTURE_TIME)) {
    assert.notDeepEqual(castMotion(0, 0, gesture, duration / 2, 'sickle'), idle, gesture);
    assert.deepEqual(castMotion(0, 0, gesture, duration, 'sickle'), idle, gesture);
  }
  for (const stance of ['seat', 'ride', 'fish']) assert.notDeepEqual(castMotion(0, 0, null, 0, null, stance), idle);
  assert.deepEqual(castMotion(60, 3, 'dance', 1, null, null, true), idle);
});

test('bedside choreography approaches gently from both seats and returns without snapping', () => {
  for (const [kind, gesture] of [['bed_cuddle', 'bedCuddle'], ['bed_kiss', 'bedKiss']]) {
    const length = GESTURE_TIME[gesture];
    for (const side of [-1, 1]) {
      const start = bedroomPose(kind, 0, side);
      const near = bedroomPose(kind, length / 2, side);
      const end = bedroomPose(kind, length, side);
      assert.equal(start.gesture, gesture);
      assert.equal(end.active, false);
      assert.equal(near.y, start.y, 'they stay seated');
      assert.ok(Math.abs(near.x - 5) < Math.abs(start.x - 5), 'both move toward the centre');
      assert.equal(start.x, end.x);
      assert.equal(start.z, end.z);
      assert.ok(Math.abs(bedroomPose(kind, length - .01, side).x - end.x) < .001);
      assert.equal(bedroomPose(kind, .1, side, true).x, near.x, 'reduced motion uses a fixed pose');
      const pose = castMotion(0, 0, near.gesture, near.age, null, 'seat', false, near.extra);
      assert.ok(pose.sway * side > 0, 'the two figures lean toward each other');
    }
    assert.ok(Math.abs(bedroomPose(kind, length / 2, 1).yaw + bedroomPose(kind, length / 2, -1).yaw) < .001);
  }
});

test('every bedroom moment plays, then both sit back on their marks; the lying ones lie down and get up again', () => {
  const rest = { [-1]: bedroomPose(null, 0, -1), [1]: bedroomPose(null, 0, 1) };
  for (const [kind, gesture] of Object.entries(BEDROOM_GESTURE)) {
    const length = GESTURE_TIME[gesture];
    assert.ok(length > 3, `${kind} lasts long enough to see`);
    for (const side of [-1, 1]) {
      for (const role of ['a', 'b']) {
        const mid = bedroomPose(kind, length / 2, side, false, role);
        const end = bedroomPose(kind, length, side, false, role);
        assert.equal(mid.active, true);
        assert.equal(mid.gesture, gesture);
        assert.equal(end.active, false);
        assert.equal(end.x, rest[side].x, `${kind} ends on the resting mark`);
        assert.equal(end.z, rest[side].z);
        for (const t of [0, length * .25, length / 2, length * .9]) {
          const p = bedroomPose(kind, t, side, false, role);
          assert.ok(p.x > 3.6 && p.x < 6.4 && p.z > 1 && p.z < 3.6, `${kind} stays on the bed`);
          const pose = castMotion(t, 0, p.gesture, p.age, null, p.stance, false, p.extra);
          assert.ok(pose.limbs.flat().every(Number.isFinite), `${kind} limbs are numbers`);
        }
        if (BEDROOM_LYING.has(gesture)) {
          assert.equal(mid.lie, 1, `${kind}: lying in the middle`);
          assert.equal(bedroomPose(kind, 0, side, false, role).lie, 0, `${kind}: starts seated`);
          assert.ok(bedroomPose(kind, length - .02, side, false, role).lie < .01, `${kind}: sits up at the end`);
          assert.equal(mid.roll, -side, 'they face each other');
        } else assert.equal(mid.lie, 0);
      }
    }
  }
});

test('Meadow reflections are available in both languages', () => {
  for (const group of ['rest', 'grow']) {
    for (let i = 0; i < 4; i++) {
      const key = `moments.wisdom.${group}.${i}`;
      assert.match(en[key], /\.$/);
      assert.match(pl[key], /\.$/);
      assert.notEqual(en[key], pl[key]);
    }
  }
});

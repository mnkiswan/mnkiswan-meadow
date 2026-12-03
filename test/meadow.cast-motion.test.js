import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bedroomPose, castMotion, GESTURE_TIME } from '../public/js/render/cast-motion.js';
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

// Directions in the character's frame: +Y is up, +Z is forward. These poses
// are independent of the imported skeleton's local axes and bind pose.
const WORK = {
  seed_bag: [.50, .25], watering_can: [.37, .65], sickle: [.62, .76],
  axe: [.75, .8], hammer: [.65, .63], feed_scoop: [.45, .35], basket: [.35, .46], compost_scoop: [.47, .49],
};

export const GESTURE_TIME = {
  work: .75, wave: 1.4, highFive: .85, heart: 1.25, cheer: 1.3,
  laugh: 1.2, dance: 2.1, come: 1.25, thumbs: 1.1, wow: 1.0, sleepy: 1.65, star: 1.0, talk: 1.65, hug: 2.8, kiss: 2.35, waltz: 4.5,
  // the couple moments (2026-12-03): real body animation, no emoji. smooch = a kiss on the lips; slowDance = a long,
  // close waltz; massage (the giver, standing behind) / relax (the one massaged); cuddle (seated, leaning into the
  // partner: extra.side); stargaze (seated, looking up, pointing); eat (a forkful of cake); yawn (goodnight)
  smooch: 3.2, slowDance: 7.5, massage: 4.2, relax: 4.2, cuddle: 4.5, stargaze: 4.0, eat: 2.6, yawn: 2.2,
  // feed = holding a fruit up to the partner's mouth (the partner plays `eat`)
  feed: 2.8, bedCuddle: 7.2, bedKiss: 5.4,
};

const smooth = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

export const BEDROOM_GESTURE = Object.freeze({ bed_cuddle: 'bedCuddle', bed_kiss: 'bedKiss' });

/** Both figures use the same elapsed time. They stay seated and return to the same resting marks. */
export function bedroomPose(kind, seconds, side, still = false) {
  const gesture = Object.hasOwn(BEDROOM_GESTURE, kind) ? BEDROOM_GESTURE[kind] : null;
  const duration = GESTURE_TIME[gesture] ?? 0;
  const active = seconds >= 0 && seconds < duration;
  const age = active && still ? duration * .5 : seconds;
  const approach = active ? smooth(age / 1.35) * smooth((duration - age) / 1.40) : 0;
  const kiss = gesture === 'bedKiss';
  return {
    active,
    gesture: active ? gesture : null,
    age,
    x: 5 + side * (.68 - (kiss ? .13 : .18) * approach),
    y: .77,
    z: 3.47 - .09 * approach,
    yaw: -side * (kiss ? .96 : .23) * approach,
    extra: active ? { side: -side, approach } : null,
  };
}

/** Blend limb direction `v` toward `to` by `k` (0..1), in place. */
function mix(v, to, k) {
  for (let i = 0; i < 3; i++) v[i] += (to[i] - v[i]) * k;
}

export function castMotion(time, speed, gesture, age = 0, tool, stance, still = false, extra = null) {
  const pose = basePose(time, speed, gesture, age, tool, stance, still);
  return romance(pose, time, gesture, age, stance, still, extra);
}

/**
 * The couple moments over the base pose (2026-12-03). Directions are in the character's frame (+Y up, +Z forward, +X
 * the character's left). `extra.side` (+1: the partner is on my left, -1: on my right) aims a cuddle; `extra.hold`
 * ({ x, z }, a unit vector to the partner in my frame) joins the near hand with theirs while the two hold hands.
 */
function romance(pose, time, gesture, age, stance, still, extra) {
  const duration = GESTURE_TIME[gesture];
  const progress = duration ? Math.min(1, Math.max(0, age / duration)) : 1;
  // a slow ease in and out: the moment holds in the middle instead of peaking once
  const beat = still || !duration || progress >= 1 ? 0 : Math.min(1, Math.sin(Math.PI * progress) * 1.8);
  const L = pose.limbs;
  const side = extra && (extra.side === 1 || extra.side === -1) ? extra.side : 1;
  if (beat > 0) {
    switch (gesture) {
      case 'bedCuddle':
      case 'bedKiss': {
        const kiss = gesture === 'bedKiss';
        const close = extra?.approach ?? beat;
        const nearArm = side > 0 ? 0 : 2;
        const farArm = side > 0 ? 2 : 0;
        const hold = close * smooth((age - .45) / .9);
        // Both keep their far hand low. The near arm rests around a shoulder for a cuddle,
        // and reaches toward the partner's upper arm for the kiss.
        mix(L[nearArm], [side * (kiss ? .48 : .81), kiss ? -.40 : -.07, .77], hold);
        mix(L[nearArm + 1], [-side * .28, -.15, kiss ? .62 : -.65], hold);
        mix(L[farArm], [-side * .18, -.92, .34], close);
        mix(L[farArm + 1], [side * .35, -.57, .53], close);
        pose.sway -= side * close * (kiss ? .15 : .24);
        pose.lean += close * (kiss ? .23 : .07);
        pose.nod += close * (kiss ? .14 : .08);
        break;
      }
      case 'smooch': {
        // arms round the partner's waist, up on tiptoe, leaning in, the head tilted for the kiss
        mix(L[0], [.2, -.25, .95], beat); mix(L[1], [-.85, .05, .5], beat);
        mix(L[2], [-.2, -.25, .95], beat); mix(L[3], [.85, .05, .5], beat);
        pose.lean += beat * .24; pose.nod += beat * .22; pose.sway += beat * .16; pose.lift += beat * .03;
        break;
      }
      case 'slowDance': {
        // close together, swaying: the left hand on the partner's shoulder, the right one round their back
        const sway = Math.sin(age * 2.2);
        mix(L[0], [.15, .35, .9], beat); mix(L[1], [-.35, .55, .75], beat);
        mix(L[2], [-.25, -.2, .95], beat); mix(L[3], [.9, .1, .4], beat);
        mix(L[4], [.04 + sway * .06, -1, sway * .12], beat); mix(L[6], [-.04 + sway * .06, -1, -sway * .12], beat);
        pose.sway += beat * sway * .1; pose.lean += beat * .06; pose.nod += beat * .1; pose.lift += beat * Math.abs(sway) * .02;
        break;
      }
      case 'massage': {
        // standing behind the partner: both hands forward on their shoulders, kneading
        const knead = Math.sin(age * 9);
        mix(L[0], [.32, -.2, .9], beat); mix(L[1], [-.2 + knead * .12, -.55, .8], beat);
        mix(L[2], [-.32, -.2, .9], beat); mix(L[3], [.2 - knead * .12, -.55, .8], beat);
        pose.lean += beat * .12; pose.nod += beat * .12;
        break;
      }
      case 'relax': {
        // the one massaged: shoulders down, head rolling gently, eyes half closed
        mix(L[0], [.12, -1, .02], beat); mix(L[2], [-.12, -1, .02], beat);
        pose.nod += beat * (.22 + Math.sin(age * 1.6) * .06); pose.sway += beat * Math.sin(age * 1.3) * .12; pose.lift -= beat * .02;
        break;
      }
      case 'cuddle': {
        // seated: lean into the partner, the near arm round their shoulders, the head on theirs
        const near = side > 0 ? 0 : 2;
        const nearFore = near + 1;
        mix(L[near], [side * .95, .35, -.05], beat); mix(L[nearFore], [-side * .35, -.2, -.6], beat);
        pose.sway += beat * side * .26; pose.nod += beat * .1;
        break;
      }
      case 'stargaze': {
        // seated: head back, one hand pointing up at the stars
        mix(L[2], [-.25, .95, .35], beat); mix(L[3], [-.1, 1, .35], beat);
        pose.nod -= beat * .42; pose.lean -= beat * .1;
        break;
      }
      case 'eat': {
        // a forkful of cake to the mouth, twice
        const bite = Math.abs(Math.sin(age * Math.PI * 1.6));
        mix(L[2], [-.3, -.45, .7], beat); mix(L[3], [.35, .55 * bite + .2, .6], beat);
        mix(L[0], [.25, -.5, .75], beat); mix(L[1], [-.6, -.1, .6], beat);
        pose.nod += beat * (.12 + bite * .06);
        break;
      }
      case 'feed': {
        // a berry held up to the partner's lips, the other hand cupped under it
        const offer = .85 + Math.sin(age * 3) * .08;
        mix(L[2], [-.18, .1, .98], beat); mix(L[3], [.12, offer * .5, .85], beat);
        mix(L[0], [.2, -.3, .9], beat); mix(L[1], [-.7, .05, .7], beat);
        pose.lean += beat * .14; pose.nod += beat * .08;
        break;
      }
      case 'yawn': {
        // a long stretch and a yawn before bed
        mix(L[0], [.35, .95, -.05], beat); mix(L[1], [-.2, 1, -.1], beat);
        mix(L[2], [-.35, .95, -.05], beat); mix(L[3], [.2, 1, -.1], beat);
        pose.nod -= beat * .3; pose.lift += beat * .03;
        break;
      }
      default:
    }
  }
  // a piggyback ride: the rider's arms round the carrier's neck (legs come from the 'ride' stance); the carrier's
  // hands behind, under the rider's knees
  if (!still && extra && extra.piggy) {
    mix(L[0], [.3, .15, .95], 1); mix(L[1], [-.85, .05, .45], 1);
    mix(L[2], [-.3, .15, .95], 1); mix(L[3], [.85, .05, .45], 1);
    pose.lean += .22;
  }
  if (!still && extra && extra.carry) {
    mix(L[0], [.42, -.62, -.6], 1); mix(L[1], [.12, -.1, -.99], 1);
    mix(L[2], [-.42, -.62, -.6], 1); mix(L[3], [-.12, -.1, -.99], 1);
    pose.lean += .18;
  }
  // holding hands: the near arm reaches down and out to the partner's hand (only while the two walk close)
  const h = extra && extra.hold;
  if (!still && h && Number.isFinite(h.x) && Number.isFinite(h.z)) {
    const left = h.x >= 0;
    const up = left ? 0 : 2;
    const sx = left ? 1 : -1;
    mix(L[up], [sx * .62, -.76, Math.max(-.1, h.z * .35) + .08], .9);
    mix(L[up + 1], [sx * .78, -.55, Math.max(-.1, h.z * .45) + .12], .9);
  }
  return pose;
}

function basePose(time, speed, gesture, age = 0, tool, stance, still = false) {
  const gait = still || stance ? 0 : Math.min(1, Math.max(0, speed) / 3);
  const step = Math.sin(time * 10) * gait;
  const breath = still ? 0 : Math.sin(time * 2.5);
  const duration = GESTURE_TIME[gesture];
  const progress = duration ? Math.min(1, Math.max(0, age / duration)) : 1;
  const beat = still || stance || progress >= 1 ? 0 : Math.sin(Math.PI * progress) ** 0.75;
  const active = beat > 0.001;
  const [reach, bend] = WORK[tool] ?? [.43, .45];
  const work = active && gesture === 'work' ? beat : 0;
  const greeting = active && ['wave', 'highFive', 'come', 'thumbs'].includes(gesture) ? beat : 0;
  const both = active && ['cheer', 'wow', 'heart', 'dance', 'star'].includes(gesture) ? beat : 0;
  const sleepy = gesture === 'sleepy' ? beat : 0;
  const laugh = active && gesture === 'laugh' ? beat : 0;
  const dance = gesture === 'dance' ? both * Math.sin(time * 13) : 0;
  const heart = gesture === 'heart' ? both : 0;
  const armsUp = both - heart;
  const swing = (gesture === 'wave' || gesture === 'come') ? Math.sin(time * 17) * greeting : 0;
  const hug = gesture === 'hug' ? beat : 0;
  const kiss = gesture === 'kiss' ? beat : 0;
  const talk = gesture === 'talk' ? beat * (.7 + .3 * Math.sin(age * 12)) : 0;
  const waltz = gesture === 'waltz' ? beat : 0;
  const rock = waltz ? waltz * Math.sin(age * 7.5) : 0;
  const seated = stance === 'seat' || stance === 'ride';
  const fishing = stance === 'fish';
  const armY = fishing ? -.55 : -.97;
  const armZ = fishing ? .75 : seated ? .37 : .08;
  return {
    // upper arm, forearm, thigh, shin: left then right
    limbs: [
      [.24 + armsUp * .35 + waltz * .7, armY + armsUp * 1.75 + hug * 1.2 + waltz * .7, armZ - step * .34 + heart * .75 + dance * .18 + hug * .92],
      [.06 - heart * .66 - hug * .62, -.91 + hug * 1.1 + waltz * .55 + armsUp * 1.75 + heart * .85, .26 - step * .35 + heart * .58 + hug * .65],
      [-.24 - armsUp * .35 - work * .22 - waltz * .7, armY + hug * 1.2 + waltz * .7 + talk * .6 + greeting * 1.48 + armsUp * 1.75 + work * bend, armZ + step * .34 + work * reach + greeting * .6 + heart * .75 + hug * .92 + kiss * .26 + talk * .38],
      [-.06 + swing * .48 + heart * .66 + hug * .62, -.91 + hug * 1.1 + waltz * .55 + talk * 1.25 + kiss * .48 + greeting * 1.99 + armsUp * 1.75 + heart * .85 + work * bend, .26 + step * .35 + work * reach + greeting * .32 + heart * .58 + hug * .65 + talk * .45],
      [seated ? .26 : .04, seated ? -.40 : -1, seated ? .9 : step * .46 + rock * .34],
      [0, -1, seated ? -.18 : Math.min(0, step) * .48],
      [seated ? -.26 : -.04, seated ? -.40 : -1, seated ? .9 : -step * .46 - rock * .34],
      [0, -1, seated ? -.18 : Math.min(0, -step) * .48],
    ],
    lift: seated ? 0 : Math.abs(step) * .055 + breath * .009 + armsUp * Math.abs(Math.sin(time * 9)) * .065,
    lean: work * .26 + laugh * .18 + gait * .08 + hug * .12 + kiss * .28,
    sway: dance * .18 + rock * .21 + kiss * .16 + breath * .025,
    nod: kiss * .14 + talk * .11 + work * .19 + sleepy * .3 + laugh * Math.sin(time * 14) * .12,
  };
}

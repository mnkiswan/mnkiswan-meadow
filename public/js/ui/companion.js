import { farmerBody, MEADOW_CAST } from '../../../shared/content/cast.js';
import { waterPlan } from '../../../shared/rules/actions/farming.js';
import { t } from '../i18n/index.js';

const FIRST_WISDOM_DELAY = 8_000;
const WISDOM_INTERVAL = 50_000;
const WISDOM_DURATION = 9_000;
const WATER_RANGE = 5;

export function nearbyWaterTarget(state, pid, pose, now) {
  if (!pose) return null;
  let nearest = null;
  let best = WATER_RANGE;
  for (const [id, crop] of Object.entries(state?.farm?.objects ?? {})) {
    if (crop.crop?.giant || !Number.isFinite(crop.x) || !Number.isFinite(crop.z)) continue;
    const distance = Math.hypot(crop.x + .5 - pose.x, crop.z + .5 - pose.z);
    if (distance >= best || waterPlan(crop, pid, { now }).mode !== 'water') continue;
    best = distance;
    nearest = { id, x: crop.x + .5, z: crop.z + .5 };
  }
  return nearest;
}

export function createCompanionMoments({ store, view, controller, ui, hud }) {
  const partner = view?.partner;
  let line = 0;
  let nextWisdomAt = performance.now() + FIRST_WISDOM_DELAY;
  let lastCompanion = null;

  function pid() {
    if (!store.ready || !store.pid || !partner?.moment) return null;
    const other = store.pid === 'p1' ? 'p2' : 'p1';
    return (hud?.isOnline?.(other) || partner.isOnline(other)) ? null : other;
  }

  function name(other) {
    const player = store.state?.players?.[other];
    const body = farmerBody(other, player);
    return player?.name ?? MEADOW_CAST[body]?.name ?? MEADOW_CAST[farmerBody(other)].name;
  }

  function speakWisdom(other) {
    const body = farmerBody(other, store.state?.players?.[other]);
    const voice = body === 'mnki' || body === 'swan' ? body : other === 'p1' ? 'mnki' : 'swan';
    const words = t(`social.companion.${voice}.${line++ % 6}`);
    view.partner.speak?.(other, words, WISDOM_DURATION);
    ui.toast(t('social.companion.says', { name: name(other), text: words }), { kind: 'love', ms: WISDOM_DURATION });
    lastCompanion = other;
    nextWisdomAt = performance.now() + WISDOM_INTERVAL;
  }

  function run(kind) {
    const other = pid();
    if (!other) return;
    if (kind === 'talk') { speakWisdom(other); return; }
    if (partner.busy?.()) return;
    const say = (key) => ui.toast(t('social.companion.says', { name: name(other), text: t(`social.companion.${key}`) }), { kind: 'love', ms: 6800 });
    const target = kind === 'work'
      ? nearbyWaterTarget(store.state, store.pid, partner.pose(store.pid), store.now()) : null;
    if (kind === 'work' && !target) { say('noCrop'); return; }
    const canStart = !controller.mode && !controller.riding && partner.moment(other, kind, {
      target,
      onArrival(arrived) {
        if (pid() !== other) return false;
        if (!arrived) { say('blocked'); return false; }
        if (kind === 'work') {
          // Watering is a normal action by the current player. The avatar only provides the animation.
          const crop = store.state?.farm?.objects?.[target.id];
          if (!crop || crop.crop?.giant || crop.x + .5 !== target.x || crop.z + .5 !== target.z
            || waterPlan(crop, store.pid, { now: store.now() }).mode !== 'water'
            || !store.act('water', { id: target.id }).ok) {
            say('workMiss');
            return false;
          }
          say('watered');
        } else say(`${kind}.line`);
      },
    });
    if (canStart) {
      const focus = target ?? partner.pose(store.pid);
      if (focus) view.focus?.(focus.x, focus.z);
    } else say('unavailable');
  }

  function tick(now = performance.now()) {
    const other = pid();
    if (other !== lastCompanion) {
      lastCompanion = other;
      nextWisdomAt = now + FIRST_WISDOM_DELAY;
    }
    if (!other || now < nextWisdomAt || document.hidden || controller.mode === 'interior'
      || partner.busy?.()) return;
    const modalOpen = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')]
      .some((dialog) => dialog.getClientRects().length > 0);
    if (modalOpen) return;
    speakWisdom(other);
  }

  const timer = setInterval(tick, 1000);
  timer?.unref?.();

  return { pid, name, run };
}

// Play is local to this panel. It does not award items or change the shared farm.
import { h } from './kit.js';
import { petFace } from './pet-art.js';
import { t } from '../../i18n/index.js';

const RACE_MS = 6500;
const FETCH_MS = 1800;
const STRIDE = 8;
const STRIDE_INTERVAL = 320;
const TARGET_MIN = 55;
const TARGET_MAX = 80;

export function dogPlay({ pet, breed }) {
  const name = pet.name;
  let game = null;
  const status = h('p.pc-dog-status', { role: 'status' }, t('home.dogPlay.intro', { name }));
  const dog = h('progress', { max: 100, value: 0, 'aria-label': name });
  const player = h('progress', { max: 100, value: 0, 'aria-label': t('home.dogPlay.you') });
  const aim = h('meter.pc-dog-aim', { min: 0, max: 100, low: TARGET_MIN, high: TARGET_MAX, optimum: 65,
    value: 0, hidden: true, 'aria-label': t('home.dogPlay.aim') });
  const startFetch = button('fetch', () => start('fetch'));
  const startRace = button('race', () => start('race'));
  const action = button('throw', act);
  const stop = button('stop', () => finish('stopped'));
  action.hidden = stop.hidden = true;
  const raceLane = h('div.pc-dog-lane', { hidden: true }, h('span', t('home.dogPlay.you')), player);
  const dogLane = h('div.pc-dog-lane', { hidden: true }, petFace('dog', breed, { size: 28 }), dog);
  const root = h('section.pc-dog-play', { 'aria-label': t('home.dogPlay.title') },
    h('div.pc-dog-buttons', startFetch, startRace, action, stop), status, aim, raceLane, dogLane);

  function button(key, click) {
    return h('button.btn.btn--paper.pn-sm', { type: 'button', on: { click, keydown: (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.stopPropagation();
        if (event.repeat) event.preventDefault();
      }
    } } }, t('home.dogPlay.' + key));
  }

  function start(kind) {
    if (game) return;
    const run = { kind, started: performance.now(), distance: 0, lastStride: -Infinity };
    game = run;
    startFetch.disabled = startRace.disabled = true;
    action.hidden = stop.hidden = false;
    action.disabled = false;
    action.textContent = t(kind === 'race' ? 'home.dogPlay.run' : 'home.dogPlay.throw');
    status.textContent = t(kind === 'race' ? 'home.dogPlay.raceHint' : 'home.dogPlay.fetchHint', { name });
    aim.value = player.value = dog.value = 0;
    aim.hidden = kind !== 'fetch';
    raceLane.hidden = dogLane.hidden = kind !== 'race';
    action.focus();
    requestAnimationFrame((now) => tick(now, run));
  }

  function finish(key) {
    const starter = game.kind === 'fetch' ? startFetch : startRace;
    game = null;
    startFetch.disabled = startRace.disabled = false;
    if ([action, stop].includes(document.activeElement)) starter.focus();
    action.hidden = stop.hidden = true;
    aim.hidden = true;
    status.textContent = t('home.dogPlay.' + key, { name });
  }

  function tick(now, run) {
    if (!root.isConnected || game !== run) return;
    const age = Math.max(0, now - game.started);
    if (game.kind === 'race') {
      dog.value = Math.min(100, age / RACE_MS * 100);
      if (age >= RACE_MS) return finish('dogWins');
    } else if (game.thrownAt !== undefined) {
      const progress = Math.min(1, (now - game.thrownAt) / FETCH_MS);
      dog.value = Math.max(0, 100 * (1 - Math.abs(2 * progress - 1)));
      if (progress === 1) return finish(game.goodThrow ? 'fetchGreat' : 'fetchDone');
    } else {
      const phase = (age % 2400) / 1200;
      aim.value = 100 * (1 - Math.abs(1 - phase));
    }
    requestAnimationFrame((next) => tick(next, run));
  }

  function act() {
    if (!game) return;
    const now = performance.now();
    if (game.kind === 'race') {
      if (now - game.started >= RACE_MS) return finish('dogWins');
      if (now - game.lastStride < STRIDE_INTERVAL) return;
      game.lastStride = now;
      game.distance += STRIDE;
      player.value = Math.min(100, game.distance);
      if (game.distance >= 100) finish('youWin');
    } else if (game.thrownAt === undefined) {
      game.thrownAt = now;
      game.goodThrow = aim.value >= TARGET_MIN && aim.value <= TARGET_MAX;
      aim.hidden = true;
      dogLane.hidden = false;
      action.hidden = true;
      stop.focus();
      status.textContent = t('home.dogPlay.fetching', { name });
    }
  }

  return root;
}

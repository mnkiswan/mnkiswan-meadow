// The Romance menu and the fade to black (owner request 2026-12-03: "the game is for adults, more intimate"). Every
// couple moment in one list; fade-to-black intimacy, never explicit. ui/social.js opens the menu (Together's 💞 button,
// or L); ui/index.js plays the fade when a goodnight or a candlelit date happens.
//
//   openRomance({ controller, at?, anchor?, onClose? }) -> close()   the menu; a choice calls controller.romance(kind)
//   fadeToBlack(kind, { name, dish?, ms? })                          the scene on screen, then the farm comes back
//   writeLetter({ controller, name })                                the love-letter sheet (2026-12-03)
//   readLetter({ controller, letter, name })                         the letter, opened (sends readLetter)
import { t } from '../i18n/index.js';
import { COOP } from '../../../shared/content/index.js';
import { loveLevel, anniversaryOf } from '../../../shared/rules/actions/coop.js';

/** [group, [[kind, emoji]]]: the menu's rows in order. Labels and hints are catalog keys romance.<kind>(.hint). */
export const ROMANCE_MENU = Object.freeze([
  ['close', [['kiss', '😘'], ['smooch', '💋'], ['hug', '🤗'], ['hold_hands', '🫶'], ['massage', '💆'], ['slow_dance', '💞'],
    ['feed', '🍓'], ['piggyback', '🎠']]],
  ['bench', [['cuddle', '🛋️'], ['stargaze', '✨'], ['cake', '🍰']]],
  ['home', [['bedroom', '🌙'], ['date', '🕯️'], ['goodnight', '🌙'], ['anniversary', '💍']]],
  ['letters', [['letter', '💌']]],
]);

/** The bedside menu (2026-12-04): sweet, playful, then close; the night together last (a fade to black, 18+). */
export const BEDROOM_MENU = Object.freeze([
  ['bedroom', [['bed_cuddle', '🤗'], ['bed_hold', '🫶'], ['bed_kiss', '😘'], ['bed_forehead', '💗'], ['bed_whisper', '🤫'],
    ['bed_massage', '💆'], ['bed_pillow', '🪶'], ['bed_spoon', '🛏️'], ['bed_night', '🕯️'], ['goodnight', '🌙']]],
]);

let open = null;

export function openRomance({ controller, at = null, anchor = null, onClose = null, store = null, bedroom = false } = {}) {
  if (open) { open(); return () => {}; }
  const box = document.createElement('div');
  box.className = 'romance-menu';
  box.setAttribute('role', 'menu');
  box.setAttribute('aria-label', t('social.romance.title'));
  const title = document.createElement('h3');
  title.textContent = t('social.romance.title');
  box.append(title);
  // the love level (both farmers' Hearts) and the days together since the farm began (2026-12-03)
  const st = store?.state;
  const me = store?.pid;
  const partner = st ? Object.keys(st.players).find((p) => p !== me) : null;
  const name = partner ? st.players[partner].name : t('common.partner');
  let ann = null;
  let letter = null;
  if (st) {
    try {
      const lv = loveLevel(st);
      const an = anniversaryOf(st, store.now());
      ann = an.today;
      letter = st.farm.coop?.letters?.[me] ?? null;
      const bar = document.createElement('div');
      bar.className = 'love';
      const k = lv.next ? (lv.hearts - lv.from) / (lv.next - lv.from) : 1;
      bar.innerHTML = '<span class="lv"></span><span class="meter"><i></i></span><span class="days"></span>';
      bar.querySelector('.lv').textContent = t('social.romance.level', { n: lv.level });
      bar.querySelector('.meter i').style.width = `${Math.round(Math.min(1, Math.max(0, k)) * 100)}%`;
      bar.querySelector('.meter').title = lv.next ? t('social.romance.levelNext', { n: lv.next - lv.hearts }) : t('social.romance.levelTop');
      bar.querySelector('.days').textContent = ann ? t(`social.romance.ann.${ann.kind}`, { n: ann.n })
        : t('social.romance.days', { n: an.days, name });
      box.append(bar);
    } catch { /* an older rules build: no meter */ }
  }
  const invite = bedroom ? st?.farm?.coop?.home : null;
  const pending = invite && COOP.home.bedroom.includes(invite.k) && store.now() - invite.at <= COOP.home.windowMs;
  if (pending) {
    const status = document.createElement('p');
    status.textContent = invite.by === me ? t('game.room.inviteSent') : t(`shell.moment.wait.${invite.k}`, { name });
    box.append(status);
  }
  const menu = bedroom ? BEDROOM_MENU : ROMANCE_MENU;
  for (const [group, rows] of menu) {
    const g = document.createElement('div');
    g.className = 'group';
    g.textContent = t(`social.romance.group.${group}`);
    box.append(g);
    for (const [kind, emoji] of rows) {
      if (kind === 'anniversary' && !ann) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.dataset.romance = kind;
      const ico = document.createElement('span');
      ico.className = 'ico';
      ico.setAttribute('aria-hidden', 'true');
      ico.textContent = emoji;
      const txt = document.createElement('span');
      const accept = pending && invite.by !== me && invite.k === kind;
      txt.textContent = t(accept ? `shell.moment.answer.${kind}` : kind === 'bedroom' ? 'game.room.bedroom' : `social.romance.${kind}`);
      const hint = document.createElement('small');
      hint.textContent = t(kind === 'bedroom' ? 'game.room.bedroomHint' : `social.romance.${kind}.hint`);
      txt.append(hint);
      b.append(ico, txt);
      b.addEventListener('click', () => {
        close();
        if (kind === 'letter') writeLetter({ controller, name });
        else controller.romance?.(kind);
      });
      box.append(b);
    }
    // a letter waits for me: open it right here; a ride on someone's back: get down
    if (group === 'letters' && letter) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'has-letter';
      b.setAttribute('role', 'menuitem');
      b.innerHTML = '<span class="ico" aria-hidden="true">💌</span><span></span>';
      b.lastChild.textContent = t('social.romance.readLetter', { name });
      b.addEventListener('click', () => { close(); readLetter({ controller, letter, name }); });
      box.append(b);
    }
  }
  const carry = st?.farm?.coop?.carry;
  if (carry && (carry.by === me || carry.rider === me) && store.now() < carry.until) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.innerHTML = '<span class="ico" aria-hidden="true">⬇️</span><span></span>';
    b.lastChild.textContent = t(carry.rider === me ? 'social.romance.getDown' : 'social.romance.putDown');
    b.addEventListener('click', () => { close(); controller.romance?.('getDown'); });
    box.insertBefore(b, box.children[2] ?? null);
  }
  const r = anchor && anchor.getClientRects().length ? anchor.getBoundingClientRect() : null;
  const x = at ? at.x : r ? r.left : innerWidth / 2 - 136;
  const y = at ? at.y : r ? r.top - 12 : innerHeight / 2;
  document.body.append(box);
  const bh = box.offsetHeight || 480;
  if (bedroom && !at && !r) {
    // the bedside menu keeps the bed in view: a column at the right edge (a phone: the lower half, scrolling)
    box.classList.add('bedside');
    const phone = innerWidth < 600;
    box.style.left = phone ? '8px' : `${Math.max(8, innerWidth - 300)}px`;
    if (phone) { box.style.right = '8px'; box.style.top = `${Math.max(8, innerHeight - Math.min(bh, innerHeight * .46) - 96)}px`; }
    else box.style.top = `${Math.max(76, Math.min(innerHeight - bh - 8, (innerHeight - bh) / 2))}px`;
  } else {
    box.style.left = `${Math.max(8, Math.min(innerWidth - 280, x))}px`;
    box.style.top = `${Math.max(8, Math.min(innerHeight - bh - 8, r ? y - bh : y - bh / 2))}px`;
  }
  const onKey = (e) => {
    const items = [...box.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  };
  const onDown = (e) => { if (!box.contains(e.target)) close(); };
  box.addEventListener('keydown', onKey);
  setTimeout(() => document.addEventListener('pointerdown', onDown, true), 0);
  function close() {
    if (!open) return;
    open = null;
    document.removeEventListener('pointerdown', onDown, true);
    box.remove();
    onClose?.();
  }
  open = close;
  box.querySelector('button')?.focus({ preventScroll: true });
  return close;
}

/** The fade to black of a goodnight or a candlelit date: about 5 s, then the farm comes back. */
export function fadeToBlack(kind, { name, dish = null, ms = 5600, delay = 3000, ann = null, annN = null } = {}) {
  // the two play their goodnight / dinner animation on the farm first (avatars-view), then the screen fades
  if (delay > 0) { setTimeout(() => fadeToBlack(kind, { name, dish, ms, delay: 0, ann, annN }), delay); return; }
  if (typeof document === 'undefined') return;
  document.querySelector('.romance-fade')?.remove();
  const el = document.createElement('div');
  el.className = 'romance-fade';
  el.setAttribute('role', 'status');
  const scene = document.createElement('div');
  scene.className = 'scene';
  // drawn with CSS (no emoji): a glowing crescent moon over twinkling stars, or two candles with flickering flames
  const big = document.createElement('div');
  const candles = kind === 'date' || kind === 'anniversary' || kind === 'night';
  big.className = candles ? 'art candles' : 'art moon';
  big.setAttribute('aria-hidden', 'true');
  if (candles) for (let i = 0; i < 2; i++) { const c = document.createElement('i'); c.className = 'candle'; c.append(document.createElement('b')); big.append(c); }
  else for (let i = 0; i < 7; i++) { const st = document.createElement('i'); st.className = `star s${i}`; big.append(st); }
  const line = document.createElement('span');
  const key = ['date', 'anniversary', 'night'].includes(kind) ? kind : 'goodnight';
  line.textContent = kind === 'anniversary' ? t(`social.romance.fade.anniversary.${ann === 'year' ? 'year' : 'month'}`, { name, n: annN ?? 1 })
    : t(`social.romance.fade.${key}`, { name });
  const sub = document.createElement('small');
  sub.textContent = t(`social.romance.fade.${key}.sub`, { dish: dish ?? '' });
  scene.append(big, line, sub);
  el.append(scene);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('on'));
  setTimeout(() => el.classList.remove('on'), ms - 1300);
  setTimeout(() => el.remove(), ms);
}

// ---- love letters (2026-12-03) -------------------------------------------------------------------------------------

function sheet(className) {
  document.querySelector('.love-letter')?.remove();
  const layer = document.createElement('div');
  layer.className = `love-letter ${className}`;
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  const paper = document.createElement('div');
  paper.className = 'paper-sheet';
  layer.append(paper);
  const close = () => { layer.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  layer.addEventListener('pointerdown', (e) => { if (e.target === layer) close(); });
  document.body.append(layer);
  return { layer, paper, close };
}

/** The writing sheet: a lined paper, a heart wax seal to send. */
export function writeLetter({ controller, name }) {
  const { paper, close } = sheet('write');
  const h = document.createElement('h3');
  h.textContent = t('social.romance.letter.to', { name });
  const area = document.createElement('textarea');
  area.maxLength = COOP.letters.maxChars;
  area.rows = 6;
  area.placeholder = t('social.romance.letter.placeholder');
  area.setAttribute('aria-label', t('social.romance.letter.to', { name }));
  const count = document.createElement('small');
  const upd = () => { count.textContent = `${area.value.length} / ${COOP.letters.maxChars}`; };
  area.addEventListener('input', upd);
  upd();
  const row = document.createElement('div');
  row.className = 'row';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'ghost';
  cancel.textContent = t('social.romance.letter.cancel');
  cancel.addEventListener('click', close);
  const send = document.createElement('button');
  send.type = 'button';
  send.className = 'seal';
  send.textContent = t('social.romance.letter.send');
  send.addEventListener('click', () => {
    const text = area.value.trim();
    if (!text) { area.focus(); return; }
    if (controller.romance?.('letter', { text })) {
      paper.classList.add('sealed');
      setTimeout(close, 650);
    }
  });
  row.append(cancel, send);
  paper.append(h, area, count, row);
  setTimeout(() => area.focus(), 0);
}

/** The letter, opened: the envelope unfolds, the words appear; reading it tells the rules (readLetter). */
export function readLetter({ controller, letter, name }) {
  const { paper, close } = sheet('read');
  const h = document.createElement('h3');
  h.textContent = t('social.romance.letter.from', { name });
  const body = document.createElement('p');
  body.className = 'words';
  body.textContent = letter.text;
  const sign = document.createElement('p');
  sign.className = 'sign';
  sign.textContent = t('social.romance.letter.sign', { name });
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'seal';
  ok.textContent = t('social.romance.letter.keep');
  ok.addEventListener('click', close);
  paper.append(h, body, sign, ok);
  controller.romance?.('readLetter');
  setTimeout(() => ok.focus(), 0);
}

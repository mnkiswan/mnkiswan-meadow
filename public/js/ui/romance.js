// The Romance menu and the fade to black (owner request 2026-12-03: "the game is for adults, more intimate"). Every
// couple moment in one list; fade-to-black intimacy, never explicit. ui/social.js opens the menu (Together's 💞 button,
// or L); ui/index.js plays the fade when a goodnight or a candlelit date happens.
//
//   openRomance({ controller, at?, anchor?, onClose? }) -> close()   the menu; a choice calls controller.romance(kind)
//   fadeToBlack(kind, { name, dish?, ms? })                          the scene on screen, then the farm comes back
import { t } from '../i18n/index.js';

/** [group, [[kind, emoji]]]: the menu's rows in order. Labels and hints are catalog keys romance.<kind>(.hint). */
export const ROMANCE_MENU = Object.freeze([
  ['close', [['kiss', '😘'], ['smooch', '💋'], ['hug', '🤗'], ['hold_hands', '🫶'], ['massage', '💆'], ['slow_dance', '💞']]],
  ['bench', [['cuddle', '🛋️'], ['stargaze', '✨'], ['cake', '🍰']]],
  ['home', [['date', '🕯️'], ['goodnight', '🌙']]],
]);

let open = null;

export function openRomance({ controller, at = null, anchor = null, onClose = null } = {}) {
  if (open) { open(); return () => {}; }
  const box = document.createElement('div');
  box.className = 'romance-menu';
  box.setAttribute('role', 'menu');
  box.setAttribute('aria-label', t('social.romance.title'));
  const title = document.createElement('h3');
  title.textContent = t('social.romance.title');
  box.append(title);
  for (const [group, rows] of ROMANCE_MENU) {
    const g = document.createElement('div');
    g.className = 'group';
    g.textContent = t(`social.romance.group.${group}`);
    box.append(g);
    for (const [kind, emoji] of rows) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.dataset.romance = kind;
      const ico = document.createElement('span');
      ico.className = 'ico';
      ico.setAttribute('aria-hidden', 'true');
      ico.textContent = emoji;
      const txt = document.createElement('span');
      txt.textContent = t(`social.romance.${kind}`);
      const hint = document.createElement('small');
      hint.textContent = t(`social.romance.${kind}.hint`);
      txt.append(hint);
      b.append(ico, txt);
      b.addEventListener('click', () => { close(); controller.romance?.(kind); });
      box.append(b);
    }
  }
  const r = anchor && anchor.getClientRects().length ? anchor.getBoundingClientRect() : null;
  const x = at ? at.x : r ? r.left : innerWidth / 2 - 136;
  const y = at ? at.y : r ? r.top - 12 : innerHeight / 2;
  document.body.append(box);
  const bh = box.offsetHeight || 480;
  box.style.left = `${Math.max(8, Math.min(innerWidth - 280, x))}px`;
  box.style.top = `${Math.max(8, Math.min(innerHeight - bh - 8, r ? y - bh : y - bh / 2))}px`;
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
export function fadeToBlack(kind, { name, dish = null, ms = 5600, delay = 3000 } = {}) {
  // the two play their goodnight / dinner animation on the farm first (avatars-view), then the screen fades
  if (delay > 0) { setTimeout(() => fadeToBlack(kind, { name, dish, ms, delay: 0 }), delay); return; }
  if (typeof document === 'undefined') return;
  document.querySelector('.romance-fade')?.remove();
  const el = document.createElement('div');
  el.className = 'romance-fade';
  el.setAttribute('role', 'status');
  const scene = document.createElement('div');
  scene.className = 'scene';
  // drawn with CSS (no emoji): a glowing crescent moon over twinkling stars, or two candles with flickering flames
  const big = document.createElement('div');
  big.className = kind === 'date' ? 'art candles' : 'art moon';
  big.setAttribute('aria-hidden', 'true');
  if (kind === 'date') for (let i = 0; i < 2; i++) { const c = document.createElement('i'); c.className = 'candle'; c.append(document.createElement('b')); big.append(c); }
  else for (let i = 0; i < 7; i++) { const st = document.createElement('i'); st.className = `star s${i}`; big.append(st); }
  const line = document.createElement('span');
  line.textContent = t(`social.romance.fade.${kind === 'date' ? 'date' : 'goodnight'}`, { name });
  const sub = document.createElement('small');
  sub.textContent = t(`social.romance.fade.${kind === 'date' ? 'date' : 'goodnight'}.sub`, { dish: dish ?? '' });
  scene.append(big, line, sub);
  el.append(scene);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('on'));
  setTimeout(() => el.classList.remove('on'), ms - 1300);
  setTimeout(() => el.remove(), ms);
}

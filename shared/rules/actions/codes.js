// Secret codes (owner request 2026-12-04): a farmer types a code in Settings › Our farm and the farm gets a gift.
//
//   redeemCode { code }   a known code (case and spaces ignored) pays its gift into the farm's wallet:
//                         'motherlode' -> 50,000 coins (granted, never counted as earned)
//                         'acorns'     -> 100 Acorns
//                         an unknown code is refused NOT_FOUND (nothing changes)
// Codes can be used again and again. Add a code: one line in CODES (and bump RULES_VERSION).
import { ERR } from '../../net/protocol.js';
import { V } from '../schema.js';
import { grant } from '../economy.js';

/** code -> the gift it pays. */
export const CODES = Object.freeze({
  motherlode: Object.freeze({ coins: 50_000, acorns: 0 }),
  acorns: Object.freeze({ coins: 0, acorns: 100 }),
});

/** The gift for what the farmer typed (trimmed, lower case, inner spaces dropped), or null. Pure. */
export function codeGift(text) {
  if (typeof text !== 'string') return null;
  const k = text.trim().toLowerCase().replace(/\s+/g, '');
  return Object.hasOwn(CODES, k) ? { code: k, ...CODES[k] } : null;
}

export const redeemCode = {
  schema: { code: V.text(32) },
  check(state, a) {
    return codeGift(a.code) ? null : ERR.NOT_FOUND;
  },
  apply(tx, a, ctx) {
    const g = codeGift(a.code);
    if (g.coins > 0) grant(tx, ctx, g.coins, `code:${g.code}`);
    if (g.acorns > 0) tx.inc(['farm', 'wallet', 'acorns'], g.acorns);
    tx.emit({ e: 'codeRedeemed', code: g.code, coins: g.coins, acorns: g.acorns, by: ctx.pid });
  },
};

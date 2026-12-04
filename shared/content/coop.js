// Co-op numbers (GDD §6.2 mechanics, §6.3 conflict rules, §6.4 activity feed). Hand-authored. Every partner
// bonus is an extra on top of a base anyone gets (R17), so nobody gains by leaving work for the partner. All
// "the other player" checks compare player ids on the server (two tabs of one player are one pid, §9 #20).
// Percentages are basis points; durations are ms.
import { sec, min, h } from './units.js';

export const COOP = {
  /** #2 pings, emotes and notes. */
  pings: { perMs: sec(1), m: 'M1a' },
  emotes: { free: ['wave', 'heart', 'laugh', 'thumbs_up', 'come_here', 'cheer', 'high_five', 'dance', 'hug', 'kiss',
    'slow_dance'], m: 'M1a' },
  notes: { maxChars: 140, maxOpen: 30, m: 'M1a' },
  /** #3 help flags: anyone may fill a flagged order / crate / request / bundle slot for the normal reward; when the
   * OTHER player fills it, +10 % XP on it and +1 Heart each. Self-fill pays no bonus (§9 #19). */
  helpFlags: { xpBonusBp: 1000, hearts: 1, m: 'M1a' },
  /** #4 partner tend: watering by anyone (crops -15 %, trees -20 %) + once per cycle the OTHER player's -5 %;
   * +1 Heart per partner-tend stroke, at most 10 a day. */
  partnerTend: { bp: 500, heartsPerStroke: 1, heartsPerDay: 10, m: 'M1a' },
  /** #5 teamwork harvest: personal XP 40 % planter / 60 % harvester; +1 Heart each per stroke, at most 10 a day. */
  teamworkHarvest: { planterBp: 4000, heartsPerStroke: 1, heartsPerDay: 10, m: 'M1a' },
  /** #6 Together Combo: both players' productive actions within 3 s on objects within 8 tiles: +10 % XP each (at
   * most 300 such actions a day), the combo meter fills; no "got there first" toast while a combo is active. */
  combo: {
    windowMs: sec(3), radius: 8, xpBonusBp: 1000, maxPerDay: 300, m: 'M1a',
    meter: [{ at: 25, items: { compost: 1 } }, { at: 50, collectionRoll: true }, { at: 100, items: { compost: 3 },
      hearts: 1 }],
  },
  /** #7 duet recipes: both press "Cook together" within 3 s: normal time, +25 % XP, +1 Heart each, a Memory Book
   * offer. Alone the same recipe slow-cooks in 2 x time with normal XP. */
  duet: { windowMs: sec(3), xpBonusBp: 2500, soloTimeBp: 20_000, hearts: 1, m: 'M1a' },
  /** #8 giant crops (L20, M1b): a 3x3 block of one crop, all composted, planted within 1 minute: 20 % chance. */
  giant: { from: 20, block: 3, plantWindowMs: min(1), chanceBp: 2000, yieldMul: 2, hp: 60, fairPoints: 25, m: 'M1b' },
  /** #9 Golden Hour (L4): once per together session (>= 8 h after the last), both avatars seated on a two-seat
   * bench for 10 s: for 30 minutes everything STARTED takes 10 % less time; +1 Heart each, a Memory Book page. */
  goldenHour: { unlock: 4, seatMs: sec(10), durationMs: min(30), bp: 1000, sessionGapMs: h(8), hearts: 1, m: 'M1a' },
  /** #10 high-five: both press it within 1.5 s with avatars within 2 tiles: a Spark, +10 % personal XP for 10 min
   * to both; 30-min cooldown; +1 Heart each for the first 3 a day. */
  highFive: { windowMs: 1500, radius: 2, sparkMs: min(10), xpBonusBp: 1000, cooldownMs: min(30), heartsFirst: 3,
    m: 'M1a' },
  /** Sweetheart Cake on the bench (owner request 2026-12-02): with both farmers seated on one two-seat bench, either
   * of them shares a Sweetheart Cake from the Barn and the two eat it together: +1 Heart each, once a farm day per
   * farmer (the cake is baked at the Bakery as usual; this only gives it a sweeter use). */
  cake: { item: 'sweetheart_cake', hearts: 1, perDay: 1, m: 'M1a' },
  /** Sweet moments (owner request 2026-12-02): a hug, a kiss on the cheek or a slow dance, from the emote wheel. Both
   * farmers choose the same one within `windowMs` with their avatars within `radius` tiles: the two do it together,
   * +`hearts` Heart each for the first of each kind a farm day (the moment itself has no limit). */
  // 2026-12-03 (owner: "not able to kiss"): 10 s to answer and 3 tiles apart, so the partner has time to read the invite
  // 2026-12-03 (owner: "the game is for adults, more intimate"): a kiss on the lips (`smooch`), holding hands (the two
  // walk hand in hand for `handsMs`) and a shoulder massage. Fade-to-black intimacy only, never explicit
  // 2026-12-03 (later): a piggyback ride (the one who asks rides on the other's back for `carryMs`) and feeding each
  // other (one fruit from the Barn: the first of `fruits` there)
  moments: { kinds: ['hug', 'kiss', 'slow_dance', 'smooch', 'hold_hands', 'massage', 'piggyback', 'feed'],
    windowMs: sec(10), radius: 3, hearts: 1, perDay: 1, handsMs: min(10), carryMs: min(2),
    fruits: ['strawberry', 'cherry', 'raspberry', 'blueberry', 'apple', 'watermelon'], m: 'M1a' },
  /** Love letters (2026-12-03): a sealed letter for the partner (at most `maxChars`), `perDay` a day per writer; the
   * partner opens it from the Romance menu: +`hearts` Heart each, for the first letter opened a day. */
  letters: { maxChars: 280, perDay: 3, hearts: 1, m: 'M1a' },
  /** Love level (2026-12-03): both farmers' Hearts together climb these thresholds (shown in the Romance menu). */
  love: { levels: [0, 10, 30, 60, 100, 160, 240, 350, 500, 700, 1000], m: 'M1a' },
  /** Anniversaries (2026-12-03): every `monthDays` farm days since the farm began a monthly one, every `yearDays` a
   * yearly one; celebrated together at the farmhouse (`homeMoment` kind 'anniversary'): Hearts and a long Spark. */
  anniversary: { monthDays: 30, yearDays: 365, month: { hearts: 3 }, year: { hearts: 10 }, sparkMs: h(1), m: 'M1a' },
  /** Cuddling on the bench (2026-12-03): both seated on one bench, heads together: +`hearts` each, once a farm day. */
  cuddle: { hearts: 1, perDay: 1, m: 'M1a' },
  /** Moments at the farmhouse (2026-12-03), fade to black on both screens. Both choose the same within `windowMs`, each
   * within `reach10` tenths of a tile of the farmhouse:
   *   goodnight  going to bed together: "Well rested together", a Spark (+10 % personal XP) for `sparkMs`, +1 Heart each
   *   date       a candlelit dinner: one dish from the Barn (the first of `dishes` there), +2 Hearts each
   * Each once a farm day per farmer. The rules never read the sky; the client offers goodnight at dusk and night. */
  /* The moonlit bedroom (2026-12-03, more 2026-12-04): both in the bedroom, one asks, the other says yes within
   * `windowMs`. Endless: any of them as often as the two like; the first of each kind a farm day gives each farmer
   * `bedHearts` Hearts (`bedHearts.bed_night` for the night together, which also gives the goodnight Spark). */
  home: { bedroom: ['bed_cuddle', 'bed_kiss', 'bed_hold', 'bed_forehead', 'bed_massage', 'bed_whisper', 'bed_pillow',
    'bed_spoon', 'bed_night'],
  kinds: ['goodnight', 'date', 'anniversary', 'bed_cuddle', 'bed_kiss', 'bed_hold', 'bed_forehead', 'bed_massage',
    'bed_whisper', 'bed_pillow', 'bed_spoon', 'bed_night'], windowMs: sec(30), reach10: 40, perDay: 1,
    bedHearts: { bed_night: 3, default: 1 }, bedNight: { sparkMs: min(30) },
    goodnight: { hearts: 1, sparkMs: min(30) },
    date: { hearts: 2, dishes: ['pumpkin_soup', 'potato_gratin', 'pizza', 'omelette', 'pancakes', 'apple_pie',
      'cherry_pie', 'lemon_cake', 'chocolate_cake', 'sweetheart_cake'] },
    m: 'M1a' },
  /** Stargazing on the bench (owner request 2026-12-02): both seated on one bench, either looks up: +`hearts` Heart each,
   * once a farm day per farmer. The rules never read the sky (each farmer's sky is a personal setting); the client
   * offers it when its own sky is at dusk or night. */
  stargaze: { hearts: 1, perDay: 1, m: 'M1a' },
  /** #11 keepsake gift: once a day per giver, a bouquet from a flower crop or a farm-produced good; leaves the Barn,
   * goes to the partner's keepsake shelf. No coins.
   * Release 1.0 (D1 Surprise gifts, features#F1; M30; critique#29): the gift waits WRAPPED in front of the farmhouse
   * porch (an object of GIFT_DEF) until the partner opens it (`openGift`); a box nobody opens goes to the shelf by
   * itself after `shelfMs` (system `_gift`, nothing lost). One waiting box per giver; a note of at most `noteMax`
   * characters; no Hearts any more (`hearts` 0: Hearts have nothing to spend on until the shop, M30). The sheet
   * offers `flowers` first. */
  keepsake: { perDay: 1, hearts: 0, shelfMs: h(48), noteMax: 80, def: 'gift_box',
    flowers: ['rose', 'lavender', 'sunflower'],
    // QA r2 F2-02: the sheet's one-tap notes travel as a token ('#thanks', shared/rules/goal-text.js giftNoteKey), never
    // as the giver's words, so each screen says them in its own language (the owners play EN on the desktop, BG on the
    // phone); a typed note stays the giver's own words
    chips: ['thanks', 'thinking', 'because'],
    // the tile in front of the farmhouse's porch steps at rot 0 (the box waits beside them: QA r1 F-05), counted from
    // the footprint's north-west corner in tiles (the model's front faces +z; tools/build-assets.mjs farmhouseW4: the
    // wing's door and steps at x -2.5 m, and from upgrade tier 2, when the wing's porch is glazed into a sunroom, the
    // main porch's steps at x +0.95 m; 1 tile = 2 m, origin at the footprint's centre)
    porch: [{ x: 0, z: 4 }, { up: 2, x: 2, z: 4 }],
    m: 'M1a' },
  /** #12 partner bottle (M2): anyone's bottle -30 % of the remaining baby time; the OTHER player's -20 % more,
   * once per baby per hour. */
  partnerBottle: { bp: 2000, everyMs: h(1), m: 'M2' },
  /** #13 petting together (GDD §3.4 rule 6; the drag itself is M1a): a pet lasts until the end of the real day,
   * +10 % bonus-product chance on every cycle that day, +20 % if both petted it. */
  petting: { soloBp: 1000, bothBp: 2000, m: 'M1a' },
  /** #16 barge "Equal Partners" (M2): when both players loaded at least one crate of a completed row, that row's
   * share of the Captain's chest gets `decorRolls` more decor roll(s). */
  equalPartners: { decorRolls: 1, m: 'M2' },
  /** #17-#19 unlock tours, welcome back, story beats: per-player seen flags. */
  tours: { maxPerTour: 3, m: 'M1a' },
  /** Thanks on activity-feed lines: +1 Heart to the actor, at most 10 received a day (§9 #21). */
  thanks: { hearts: 1, maxReceivedPerDay: 10, m: 'M1a' },
};

/** §6.3 conflict and anti-frustration rules. */
export const SAFETY = {
  /** BIG_SPEND (soft confirm + a toast for the partner): a purchase above 25 % of the spendable treasury AND above
   * 1,000 coins, or >= 10 Acorns in one purchase, or >= 10 Acorns by one player in one day (Hurry counts). */
  bigSpend: { shareBp: 2500, minCoins: 1000, acorns: 10, acornsPerPlayerDay: 10 },
  /** 10-minute undo on purchases and placements of pristine objects (100 % refund), trash and move back. */
  undoMs: min(10),
  trashMs: min(10),
  moveBackMs: min(10),
  /** Wishlist (L9): coins set aside buy the item when funded; withdrawing from the partner's wish auto-releases
   * after 12 h when they are offline. */
  wishlist: { unlock: 9, autoReleaseMs: h(12), maxWishes: 6, m: 'M1a' },
  /** Keep N: a farm-wide "keep at least N" per item with a soft confirm naming who set it (Wood keeps 20). */
  keep: { max: 9999, m: 'M1a' },
  /** "Mia got there first" toasts are coalesced per 500 ms (never while a Together Combo is active). */
  lostRaceToastMs: 500,
};

/** §6.4 activity feed: bottom-left lines, the Journal history and the per-player recap draw from the same ring. */
export const FEED = {
  visibleLines: 5,
  fadeMs: sec(8),
  historyMax: 60,
  bigPurchase: 1000,
  coalesceMs: sec(2),
};

/**
 * The wrapped gift on the porch (release 1.0, D1): a 1 x 1 object the rules place (keepsake) and remove (openGift,
 * `_gift`); never bought, moved, stored or sold. life-feel's render/gift-view.js draws it (a crate body with a ribbon
 * and bow in the giver's colour); render-look's objects-view skips kind 'gift' like kind 'crate'.
 */
export const GIFT_DEF = {
  id: 'gift_box', name: 'Surprise', m: 'M1a', kind: 'gift', layer: 'object', size: [1, 1], shop: false,
  movable: false, panel: null, model: 'props/gift_box',
  text: 'A surprise wrapped by your partner. Open it with a click or a tap.',
};

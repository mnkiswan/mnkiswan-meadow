// Secret codes (owner request 2026-12-04): 'motherlode' grants 50,000 coins, 'acorns' 100 Acorns; anything else is
// refused NOT_FOUND and changes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERR } from '../shared/net/protocol.js';
import { codeGift } from '../shared/rules/actions/codes.js';
import { farmAt, runDue, act, actOk, valid, T0 } from './helpers/rules-goals.js';

test('codeGift: case and spaces do not matter, unknown codes are null', () => {
  assert.equal(codeGift('motherlode').coins, 50_000);
  assert.equal(codeGift('  MotherLode ').coins, 50_000);
  assert.equal(codeGift('ACORNS').acorns, 100);
  assert.equal(codeGift('nope'), null);
  assert.equal(codeGift('constructor'), null);
  assert.equal(codeGift(''), null);
});

test('motherlode adds 50,000 coins, every time', () => {
  const s = farmAt(3);
  runDue(s, T0);
  const c0 = s.farm.wallet.coins;
  actOk(s, 'redeemCode', { code: 'motherlode' }, { pid: 'p1', now: T0 });
  assert.equal(s.farm.wallet.coins, c0 + 50_000);
  actOk(s, 'redeemCode', { code: 'Motherlode' }, { pid: 'p2', now: T0 + 1000 });
  assert.equal(s.farm.wallet.coins, c0 + 100_000);
  valid(s);
});

test('acorns adds 100 Acorns', () => {
  const s = farmAt(3);
  runDue(s, T0);
  const a0 = s.farm.wallet.acorns;
  const c0 = s.farm.wallet.coins;
  actOk(s, 'redeemCode', { code: 'acorns' }, { pid: 'p1', now: T0 });
  assert.equal(s.farm.wallet.acorns, a0 + 100);
  assert.equal(s.farm.wallet.coins, c0);
  valid(s);
});

test('an unknown code is refused and changes nothing', () => {
  const s = farmAt(3);
  runDue(s, T0);
  const before = JSON.stringify(s.farm.wallet);
  assert.equal(act(s, 'redeemCode', { code: 'free stuff' }, { pid: 'p1', now: T0 }).code, ERR.NOT_FOUND);
  assert.equal(JSON.stringify(s.farm.wallet), before);
});

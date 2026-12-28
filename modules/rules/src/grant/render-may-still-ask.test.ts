import { expect, test } from 'bun:test';
import { renderMayStillAsk } from './render-may-still-ask.ts';

test('it gives each operation that may still ask its reason', () => {
  expect(
    renderMayStillAsk([
      { operation: 'wallet.pay', reason: 'always-asks' },
      { operation: 'secrets.use', reason: 'never-standing' },
      { operation: 'mail.send', reason: 'ask-rule' },
      { operation: 'web.open', reason: 'deny-rule' },
    ]),
  ).toBe(
    'wallet.pay: some actions need your approval unless a rule you wrote explicitly allows them; secrets.use: no standing rule may cover it; mail.send: an ask rule that reads the call can still ask; web.open: a deny rule may still refuse this call',
  );
});

test('it says nothing when nothing may still ask', () => {
  expect(renderMayStillAsk([])).toBe('');
});

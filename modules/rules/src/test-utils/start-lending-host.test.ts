import { expect, test } from 'bun:test';
import { startLendingHost } from './start-lending-host.ts';

test('it takes "it happened" with no tap, for an action that takes one', async () => {
  const host = await startLendingHost();

  await host.loseLoan();

  const answered = await host.answer('happened', 'none');
  const card = await host.readCard();

  expect({ answered, card }).toMatchObject({
    answered: { kind: 'done', value: { kind: 'answered', result: { kind: 'done' } } },
    card: undefined,
  });
});

test('it refuses to send it again with no tap, and sends it with one', async () => {
  const host = await startLendingHost();

  await host.loseLoan();

  const before = host.attempts.length;

  const refused = await host.answer('retry', 'none');

  const afterRefusal = host.attempts.length;

  const taken = await host.answer('retry', 'recent');

  expect({ refused, sent: afterRefusal - before, taken }).toMatchObject({
    refused: { kind: 'denied', reason: { text: 'it needs a recent passkey tap' }, canRetry: true },
    sent: 0,
    taken: { kind: 'done', value: { kind: 'answered' } },
  });
});

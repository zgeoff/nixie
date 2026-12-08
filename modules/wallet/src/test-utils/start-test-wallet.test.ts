import { expect, test } from 'bun:test';
import { startTestWallet } from './start-test-wallet';

test('it refuses a tool that the wallet does not hold', async () => {
  const wallet = await startTestWallet();

  expect(() => wallet.callTool('wallet.pay', {})).toThrow('the test holds no tool wallet.pay');
});

test('it reads an empty wallet as no card and no purchase', async () => {
  const wallet = await startTestWallet();
  const outcome = await wallet.callTool('wallet.read', {});

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { cards: [], purchases: [], subscriptions: [], next: null },
  });
});

import { expect, test } from 'bun:test';
import { isBrokerRunEnabled } from './is-broker-run-enabled';

test('it enables a run that has the contract flag, the broker flag and a token', () => {
  expect(
    isBrokerRunEnabled({
      NIXIE_SDK_CONTRACT: '1',
      NIXIE_SDK_CONTRACT_BROKER: '1',
      ANTHROPIC_AUTH_TOKEN: 'placeholder',
    }),
  ).toStrictEqual(true);
});

test('it skips a contract run that has no broker flag', () => {
  expect(
    isBrokerRunEnabled({ NIXIE_SDK_CONTRACT: '1', ANTHROPIC_AUTH_TOKEN: 'placeholder' }),
  ).toStrictEqual(false);
});

test('it skips a run that has the broker flag and no contract flag', () => {
  expect(
    isBrokerRunEnabled({ NIXIE_SDK_CONTRACT_BROKER: '1', ANTHROPIC_AUTH_TOKEN: 'placeholder' }),
  ).toStrictEqual(false);
});

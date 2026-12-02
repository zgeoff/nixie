import { expect, test } from 'bun:test';
import { isContractRunEnabled } from './is-contract-run-enabled';

test('it enables a run that has the flag and a token', () => {
  expect(
    isContractRunEnabled({ NIXIE_SDK_CONTRACT: '1', ANTHROPIC_AUTH_TOKEN: 'placeholder' }),
  ).toBe(true);
});

test('it enables a run that has the flag and an API key', () => {
  expect(isContractRunEnabled({ NIXIE_SDK_CONTRACT: '1', ANTHROPIC_API_KEY: 'placeholder' })).toBe(
    true,
  );
});

test('it skips a run that has the flag and no credential', () => {
  expect(isContractRunEnabled({ NIXIE_SDK_CONTRACT: '1', ANTHROPIC_AUTH_TOKEN: '' })).toBe(false);
});

test('it skips a run that has a credential and no flag', () => {
  expect(isContractRunEnabled({ ANTHROPIC_AUTH_TOKEN: 'placeholder' })).toBe(false);
});

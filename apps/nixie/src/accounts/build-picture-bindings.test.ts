import { expect, test } from 'bun:test';
import { buildPictureBindings } from './build-picture-bindings.ts';

test('it binds a saved OpenAI profile and the shipped default to the same imported drawing account', () => {
  const binding = { provider: 'openai-key', connectionID: 'field' };
  const accounts = buildPictureBindings(new Map([['openai', binding]]), true);

  expect([accounts.get('openai'), accounts.get('openai-key')]).toStrictEqual([binding, binding]);
});

test('it renames the former product of an unbound profile without inventing a key', () => {
  const accounts = buildPictureBindings(new Map(), true);

  expect(accounts.get('openai')).toStrictEqual({ provider: 'openai-key', connectionID: null });
});

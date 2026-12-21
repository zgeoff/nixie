import { expect, test } from 'bun:test';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { pickModelHostDeps } from './pick-model-host-deps.ts';

test('it passes the model and its code runner to the host when a code image is set', () => {
  const model = { bootstrap: null, makeProvider: () => buildScriptedProvider([]).provider };
  const code = { runtime: createFakeRuntime().runtime, image: 'nixie-code' };

  expect(pickModelHostDeps({ model, code })).toStrictEqual({ model, code });
});

test('it passes the model alone when no code image is set', () => {
  const model = { bootstrap: null, makeProvider: () => buildScriptedProvider([]).provider };

  expect(pickModelHostDeps({ model, code: null })).toStrictEqual({ model });
});

test('it passes nothing when no model is set', () => {
  expect(pickModelHostDeps(null)).toStrictEqual({});
});

import { expect, test } from 'bun:test';
import { buildScriptedModel } from './build-scripted-model.ts';

test('it builds a ready model with the window and the tool loading that a test chose', () => {
  expect(buildScriptedModel({ contextWindow: 900, canLoadTools: true })).toMatchObject({
    kind: 'ready',
    contextWindow: 900,
    canLoadTools: true,
  });
});

import { expect, test } from 'bun:test';
import { startLoopGuest } from '@heynixie/sessions/runner';
import { buildScriptedLoopGuest } from '@heynixie/sessions/test-utils';
import { buildTestModelsConfig } from '../test-utils/build-test-models-config';
import { buildLoopSettings } from './build-loop-settings';

function setupTest() {
  return {
    config: {
      models: buildTestModelsConfig({ modelURL: 'https://models.example.test' }),
      erasure: { stuckAfterMs: 300_000, expireAfterMs: 86_400_000 },
    },
  };
}

test('it starts the loop guest in the sandbox, with the limits of the config, when no harness scripts one', () => {
  const ctx = setupTest();
  const settings = buildLoopSettings(ctx.config, undefined);

  expect(settings).toStrictEqual({
    startGuest: startLoopGuest,
    unansweredLimit: ctx.config.models.limits.unansweredRequests,
    expireAfterMs: 86_400_000,
  });
});

test('it starts the scripted guest of a test build whose crash harness scripts one', () => {
  const ctx = setupTest();
  const loopGuest = buildScriptedLoopGuest([]);
  const settings = buildLoopSettings(ctx.config, { loopGuest });

  expect(settings.startGuest).toBe(loopGuest.startGuest);
});

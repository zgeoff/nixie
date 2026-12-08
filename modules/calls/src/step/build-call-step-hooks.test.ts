import { expect, test } from 'bun:test';
import { startTestCalls } from '../test-utils';
import { buildCallStepHooks } from './build-call-step-hooks';

test("it gives a call's session the hang-up tool, and leaves out the ring, so a call never rings", async () => {
  const calls = await startTestCalls();

  const hooks = buildCallStepHooks(calls.context, ['call.ring', 'time.now']);

  expect({
    added: hooks.addedToolNames,
    excluded: hooks.excludedToolNames,
  }).toStrictEqual({ added: ['call.hang_up'], excluded: ['call.ring'] });
});

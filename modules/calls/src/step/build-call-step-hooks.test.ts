import { expect, test } from 'bun:test';
import { startTestCalls } from '../test-utils';
import { buildCallStepHooks } from './build-call-step-hooks';

test('it discards active speech sessions when the caller forgets a source', async () => {
  const calls = await startTestCalls();

  const hooks = buildCallStepHooks(calls.context);

  calls.context.sessions.set('call-1', 'session-1');

  await hooks.clearSpeech?.();

  expect(calls.context.sessions.size).toBe(0);
  expect(calls.speech.calls).toStrictEqual([{ method: 'close', sessionID: 'session-1' }]);
});

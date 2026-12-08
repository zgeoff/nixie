import { onTestFinished } from 'bun:test';
import type { APIContext } from '@heynixie/api';
import { defaultAPISettings, messageRecordKinds, sessionHooks } from '@heynixie/api';
import { startTestAPI } from '@heynixie/api/test-utils';
import invariant from 'tiny-invariant';
import { createCallsProcedures } from '../api/create-calls-procedures';
import { doNotDisturbProjection } from '../do-not-disturb/do-not-disturb-projection';
import { callsProjection } from '../projection/calls-projection';
import { callMessageKinds } from '../record/call-message-kinds';
import { buildCallSessionHook } from '../session/build-call-session-hook';
import type { TestCallsContext, TestCallsOptions } from './start-test-calls';
import { buildTestCallsContext } from './start-test-calls';

// The API of a nixie whose config has the voice section: the calls procedures run over a calls
// context on the fake speech layer, the call follows its session out, the API carries spoken lines
// as messages, and the log folds the call records. The hooks and message kinds empty at the end.
export async function startTestCallsAPI(
  options: TestCallsOptions,

  // a session of the device scope exists only with the devices feature on
  features: APIContext['features'] = [],
) {
  const built: TestCallsContext[] = [];

  const api = await startTestAPI(defaultAPISettings, {
    features,
    projections: [callsProjection, doNotDisturbProjection],
    extend: (base) => {
      const calls = buildTestCallsContext(base, options);

      built.push(calls);
      sessionHooks.set([buildCallSessionHook(calls.context)]);
      messageRecordKinds.set(callMessageKinds);

      onTestFinished(() => {
        sessionHooks.set([]);
        messageRecordKinds.set([]);
      });

      return {
        readFeatureProcedures: () => ({
          calls: (context) => createCallsProcedures(calls.context, context),
        }),
      };
    },
  });

  const [calls] = built;

  invariant(calls !== undefined, 'the test turns calls on');

  return { ...api, calls };
}

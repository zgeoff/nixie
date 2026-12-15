import type { CallsContext, RingPush, SpeechLayer } from '@heynixie/calls';
import invariant from 'tiny-invariant';
import { buildServerCalls } from '../call/build-server-calls';
import type { ServerContext } from '../server/create-server-context';
import { buildTaskMessaging } from '../utils/build-task-messaging';
import type { ServerInputs } from './server-inputs';

// The calls module, which starts only with the voice section. Without a speech layer, a call
// refuses to start, and without the web push sender, a ring is refused as no_device.
export function startCallsPart(
  inputs: ServerInputs,
  context: ServerContext,
  speech: SpeechLayer | null,
  ring: RingPush | null,
): CallsContext {
  const options = inputs.options;
  const voice = options.config.voice;
  const api = context.apiContext;

  invariant(voice !== undefined, 'the calls part starts only with a voice section');
  invariant(api.budgets !== undefined, 'the server holds the budgets that a call counts against');
  invariant(api.queueRunnerActions !== undefined, 'the server holds the queue runner actions');

  return buildServerCalls({
    log: api.log,
    clock: api.clock,
    definitions: api.definitions,
    budgets: api.budgets,
    inForce: context.inForce,
    voice,
    logEvent: options.log,
    speech,
    messaging: buildTaskMessaging(options.config),
    ring,
    quietHours: options.config.quiet_hours,
    readZone: () => api.readZone('owner'),
    tasks: {
      log: api.log,
      clock: api.clock,
      definitions: api.definitions,
      runSettings: api.runSettings,
      runners: api.runners,
      queueRunnerActions: api.queueRunnerActions,
    },
  });
}

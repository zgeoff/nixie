import { messageRecordKinds, sessionHooks } from '@heynixie/api';
import { buildCallSessionHook, callMessageKinds, startCallSweep } from '@heynixie/calls';
import type { AnyPartDeclaration } from '../types';
import type { ServerPartValues } from './server-part-values';
import { startCallsPart } from './start-calls-part';

export const callsPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
  {
    // The calls module: the speech layer, the call tasks' context, the ring's web push, the
    // hang-up on sign-out, and the lines the API carries as messages for the call screen's captions.
    name: 'calls',
    feature: 'voice',
    needs: ['inputs', 'context', 'push_send'],
    start: async (reader) => {
      const inputs = reader.get('inputs');
      const calls = startCallsPart(inputs, reader.get('context'), reader.get('push_send'));
      const earlier = sessionHooks.list();
      const earlierMessageKinds = messageRecordKinds.list();

      sessionHooks.set([...earlier, buildCallSessionHook(calls.context)]);
      messageRecordKinds.set([...earlierMessageKinds, ...callMessageKinds]);

      await inputs.work.defer(() => {
        sessionHooks.set(earlier);
        messageRecordKinds.set(earlierMessageKinds);
      });

      return calls;
    },
  },
  {
    // Charges each started minute of a live call, and ends a call that never connects or lost its
    // speech session.
    name: 'calls_sweep',
    feature: 'voice',
    needs: ['server_parts', 'runners', 'calls'],
    start: async (reader) => {
      const sweep = startCallSweep(reader.get('calls').context);

      await reader.get('server_parts').cleanup.defer(() => sweep.stop());
    },
  },
];

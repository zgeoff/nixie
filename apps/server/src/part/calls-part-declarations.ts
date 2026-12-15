import { buildFakeSpeechLayer } from '@heynixie/calls/test-utils';
import invariant from 'tiny-invariant';
import { buildServerSpeech } from '../call/build-server-speech';
import { buildRingPush } from '../channels/build-ring-push';
import type { AnyPartDeclaration } from '../types';
import type { ServerPartValues } from './server-part-values';

export const callsPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
  {
    name: 'speech',
    feature: 'voice',
    needs: ['inputs'],
    start: (reader) => {
      const options = reader.get('inputs').options;
      const voice = options.config.voice;

      invariant(voice !== undefined);

      const fake =
        NIXIE_TEST_BUILD && options.harness !== undefined && options.speech === undefined
          ? buildFakeSpeechLayer()
          : null;

      return Promise.resolve({
        fake,
        layer:
          options.speech ??
          fake ??
          buildServerSpeech({
            voice,
            credentials: options.credentials,
            clock: options.writer.clock,
            logEvent: options.log,
          }),
      });
    },
  },
  {
    name: 'ring_delivery',
    feature: 'voice',
    needs: ['inputs', 'push_send'],
    start: (reader) => {
      const push = reader.get('inputs').options.config.channels?.push;
      const send = reader.get('push_send');

      const delivery =
        push === undefined || send === null ? null : buildRingPush(send, push.client_url);

      return Promise.resolve(delivery);
    },
  },
  {
    name: 'voice_steps',
    feature: 'voice',
    needs: ['voice', 'tools'],
    start: (reader) => Promise.resolve(reader.get('voice').bindTools(reader.get('tools'))),
  },
  {
    name: 'calls_sweep',
    feature: 'voice',
    needs: ['server_parts', 'runners', 'voice'],
    start: async (reader) => {
      const sweep = reader.get('voice').startSweep();

      await reader.get('server_parts').cleanup.defer(() => sweep.stop());
    },
  },
];

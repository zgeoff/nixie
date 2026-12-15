import { buildFakeSpeechLayer } from '@heynixie/calls/test-utils';
import invariant from 'tiny-invariant';
import type { ServerPartValues } from '../part/server-part-values';
import type { PartDeclaration } from '../types';
import { buildServerSpeech } from './build-server-speech';

export const speechProvider: PartDeclaration<ServerPartValues, 'speech'> = {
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
};

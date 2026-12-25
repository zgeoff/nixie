import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { LISTENER_PROJECTION } from './listener/listener-projection.ts';
import { readHasKey } from './listener/read-has-key.ts';
import { buildAsk } from './operations/build-ask.ts';
import { buildChange } from './operations/build-change.ts';
import { buildConnect } from './operations/build-connect.ts';
import { buildDisconnect } from './operations/build-disconnect.ts';
import { buildRead } from './operations/build-read.ts';
import { createListenerTable } from './schema/create-listener-table.ts';
import { buildRecordingsSettings } from './settings/build-recordings-settings.ts';
import type { Listener, PaidPort, ReadZone, RecordingsTables } from './types.ts';

export interface RecordingsOptions {
  readonly listener: Listener;

  // Keeps the allowance that each question counts against.
  readonly paid: PaidPort;

  // The user's zone, for the date in a refusal.
  readonly readZone: ReadZone;
}

// Questions about a recording, which a second model listens to, so the assistant can run on any model.
export function createRecordings(options: RecordingsOptions) {
  const listener = options.listener;
  const settings = buildRecordingsSettings(listener.defaults);

  const kit = defineFeature<RecordingsTables>()({
    name: 'recordings',

    // Neither holds a word of the user, and a forget would leave the key behind.
    subjects: {
      listener: { shortIDPrefix: 'lis', neverForgotten: true },
      settings: { shortIDPrefix: 'rcs', neverForgotten: true },
    },
    migrations: [...settings.migrations, { name: 'create-listener', up: createListenerTable }],
    uses: { files: files.use(), keys: secrets.use({ type: 'listener-key' }) },
  });

  const keys = kit.uses.keys;

  const feature = kit.feature({
    about: 'ask what a recording says or how it sounds.',
    operations: {
      'recordings.ask': kit.operation(
        buildAsk({
          listener,
          settings,
          keys,
          paid: options.paid,
          readZone: options.readZone,
          files: kit.uses.files,
        }),
      ),
      'recordings.read': kit.operation(buildRead(listener, settings)),
      'recordings.connect': kit.operation(buildConnect(listener, keys)),
      'recordings.change': kit.operation(buildChange(listener, settings)),
      'recordings.disconnect': kit.operation(buildDisconnect(listener, keys)),
    },
    projections: [kit.projection(settings.projection), kit.projection(LISTENER_PROJECTION)],
  });

  return {
    feature,

    // Whether a key is kept, so nixie takes a sound file only while something can listen to it.
    isListening: kit.readPort(readHasKey),
  };
}

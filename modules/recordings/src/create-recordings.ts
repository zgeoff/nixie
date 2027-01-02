import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { buildAsk } from './operations/build-ask.ts';
import { buildChange } from './operations/build-change.ts';
import { buildRead } from './operations/build-read.ts';
import { addListenerOrigin } from './schema/add-listener-origin.ts';
import { createListenerTable } from './schema/create-listener-table.ts';
import { buildRecordingsSettings } from './settings/build-recordings-settings.ts';
import type { Listener, PaidPort, RecordingsTables } from './types.ts';

export interface RecordingsOptions {
  readonly listener: Listener;

  // Records what each question costs.
  readonly paid: PaidPort;
}

// Questions about a recording, which a second model listens to, so the assistant can run on any model.
export function createRecordings(options: RecordingsOptions) {
  const listener = options.listener;
  const settings = buildRecordingsSettings({ ...listener.defaults, connectionID: null });

  const kit = defineFeature<RecordingsTables>()({
    name: 'recordings',

    // Neither holds a word of the user, and a forget would leave the key behind.
    subjects: {
      listener: { shortIDPrefix: 'lis', forget: 'never' },
      settings: { shortIDPrefix: 'rcs', forget: 'never' },
    },
    migrations: [
      ...settings.migrations,
      { name: 'create-listener', up: createListenerTable },
      { name: 'add-listener-origin', up: addListenerOrigin },
      { name: 'drop-listener', up: (db) => db.schema.dropTable('recordings_listener').execute() },
    ],
    uses: {
      files: files.use(),
    },
  });

  const feature = kit.feature({
    about: 'ask about a recording and manage the service that listens to it.',
    operations: {
      'recordings.ask': kit.operation(
        buildAsk({
          listener,
          settings,
          paid: options.paid,
          files: kit.uses.files,
        }),
      ),
      'recordings.read': kit.operation(buildRead(listener, settings)),
      'recordings.change': kit.operation(buildChange(settings, listener)),
    },
    projections: [kit.projection(settings.projection)],
  });

  const readSelection = kit.readPort(async (tx) => {
    const current = await settings.read(tx);

    return current.values;
  });

  return { feature, readSelection };
}

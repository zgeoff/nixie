import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { LISTENER_PROJECTION } from './listener/listener-projection.ts';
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
      'recordings.change': kit.operation(buildChange(settings, listener.defaults)),
    },
    projections: [kit.projection(settings.projection), kit.projection(LISTENER_PROJECTION)],
  });

  const readLegacy = kit.readPort(async (tx) => {
    const row = await tx.db.selectFrom('recordings_listener').selectAll().executeTakeFirst();

    return row === undefined
      ? null
      : {
          ref: row.key_ref,
          actionID: row.action_id,
          eventID: row.event_id,
          subjectID: row.subject_id,
        };
  });

  const bindLegacy = kit.port(async (tx, connectionID: string) => {
    const changed = await settings.change(tx, { connectionID });

    if (changed.kind === 'invalid') {
      throw new Error('Could not bind the listener account.');
    }
  });

  const readSelection = kit.readPort(async (tx) => {
    const current = await settings.read(tx);

    return current.values;
  });

  return { feature, readLegacy, bindLegacy, readSelection };
}

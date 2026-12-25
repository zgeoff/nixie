import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { writeStoredNote } from './write-stored-note.ts';

test('it leaves a note in the store for the nixie that starts on it next', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-stored-note-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const store = await writeInstalledStore(folder);
  const noteID = await writeStoredNote(store, systemClock, { title: 'Beds', body: 'Sow beans.' });

  const started = await startTestNixie({
    config: { ...store, homeZone: 'UTC' },
    deps: { clock: systemClock, ids: systemIDs, log: throwHookFailure },
  });

  invariant(started.kind === 'started', `nixie did not start: ${started.kind}`);

  onTestFinished(async () => {
    await started.nixie.stop({ graceMs: 0 });
  });

  const listed = await started.nixie.you.act('notebook.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: { notes: [{ noteID, title: 'Beds' }] },
  });
});

import { expect, test } from 'bun:test';
import { startAssistantTestHost } from '../../loop/test-utils/start-assistant-test-host.ts';
import { writeTestNote } from './write-test-note.ts';

test('it writes a note that you can list', async () => {
  const testHost = await startAssistantTestHost([]);
  const written = await writeTestNote(testHost.nixie, { title: 'Beds', body: 'Sow beans.' });
  const listed = await testHost.nixie.you.act('notebook.list', {});

  expect({ written, listed }).toMatchObject({
    written: { kind: 'done' },
    listed: { kind: 'done', value: { notes: [{ title: 'Beds' }] } },
  });
});

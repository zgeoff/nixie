import { expect, test } from 'bun:test';
import { startTestMemory, writeOwnerMessageRecord } from '../test-utils';
import { readViewSources } from './read-view-sources';

test('it shows the whole text of a cited event, past 2,000 characters', async () => {
  const memory = await startTestMemory();

  const text = `${'The ferry timetable changed. '.repeat(100)}The last boat leaves at 9.`;

  const eventID = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text,
    spans: [{ start: 0, end: text.length, source: 'typed' }],
  });

  const sources = await readViewSources(memory.log, [
    { eventID, kind: 'owner_message', tool: null, task: null, isForgotten: false },
  ]);

  expect(sources).toStrictEqual([
    { eventID, kind: 'owner_message', tool: null, task: null, isForgotten: false, text },
  ]);
});

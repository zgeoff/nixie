import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { startTestTasks } from '@heynixie/sessions/test-utils';
import invariant from 'tiny-invariant';
import { readSmallTalk } from './read-small-talk';

async function setupTest() {
  const tasks = await startTestTasks({ recordsAtMs: Date.parse('2027-03-09T03:00:00Z') });

  const writeSpoke = async (text: string) => {
    await writeRecords(tasks.context.log, [
      {
        kind: 'call.spoke',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'call-task',
        payload: {
          callID: 'c1',
          lineID: 'l1',
          speaker: 'speech_layer',
          model: 'grok-voice',
          heardChars: text.length,
        },
        erasable: { text },
      },
    ]);
  };

  return { context: tasks.context, writeSpoke };
}

test.each([true, false])(
  'it includes speech in the closing context only for a native call (%s)',
  async (native) => {
    const ctx = await setupTest();

    await ctx.writeSpoke('Hello.');

    const [closing] = await writeRecords(ctx.context.log, [
      {
        kind: 'call.closing',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'call-task',
        payload: { callID: 'c1', ...(native ? { native: true } : {}) },
      },
    ]);

    invariant(closing, 'the closing was written');

    const lines = await readSmallTalk(ctx.context, closing);

    const expected = native ? ['Assistant: Hello.'] : [];

    expect(lines).toStrictEqual(expected);
  },
);

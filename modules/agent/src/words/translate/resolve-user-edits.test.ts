import { expect, test } from 'bun:test';
import type { ActionID, ActionResult } from '@heynixie/kernel';
import { field } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import { resolveOutput } from './resolve-output.ts';
import { resolveUserEdits } from './resolve-user-edits.ts';

function setupTest() {
  const schema = z.toJSONSchema(z.object({ text: z.string(), file: field.file() }));

  return {
    resolve: (result: ActionResult) =>
      resolveUserEdits(
        {
          resolveOutput: (type, value) =>
            resolveOutput(type, value, {
              shortIDs: {
                readShortID: () => Promise.resolve('fle_7q3z'),
                resolve: () => Promise.resolve(null),
              },
              fileType: 'files.file',
              readZone: () => Promise.resolve('UTC'),
              times: 'shown',
              names: 'shown',
              readFile: () => Promise.resolve(null),
            }),
        },
        schema,
        result,
        { threadID: null },
      ),
  };
}

test('it gives each new value as a model reads its field', async () => {
  const ctx = setupTest();

  const shown = await ctx.resolve({
    kind: 'done',
    actionID: toTagged<ActionID>('a-1'),
    value: null,
    edits: [
      { path: ['text'], label: 'Text', value: 'peas' },
      { path: ['file'], label: 'File', value: 'file-1' },
    ],
  });

  expect(shown).toStrictEqual([
    { path: ['text'], label: 'Text', value: 'peas' },
    { path: ['file'], label: 'File', value: 'fle_7q3z' },
  ]);
});

test('it leaves out an edit that an old message kept with no value', async () => {
  const ctx = setupTest();

  const kept = z.custom<ActionResult>().parse({
    kind: 'done',
    actionID: 'a-1',
    value: null,
    edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
  });

  const shown = await ctx.resolve(kept);

  expect(shown).toStrictEqual([]);
});

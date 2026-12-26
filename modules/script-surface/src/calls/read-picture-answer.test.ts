import { expect, test } from 'bun:test';
import { createModelWords } from '@heynixie/agent';
import { createSurfaceHost } from '@heynixie/agent/test-utils';
import type { SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { JsonValue } from '@heynixie/script-replay';
import { buildShed } from '../test-utils/build-shed.ts';
import { readPictureAnswer } from './read-picture-answer.ts';

async function setupTest() {
  const types = new Map([
    ['chart', 'image/png'],
    ['sheet', 'text/csv'],
  ]);

  const words = createModelWords({
    readZone: () => Promise.resolve('UTC'),
    files: {
      subjectType: 'files.file',
      readInfo: (threadID, fileID) => {
        const mediaType = threadID === 'home' ? types.get(fileID) : undefined;
        const info = mediaType === undefined ? null : { name: fileID, mediaType, bytes: 5 };

        return Promise.resolve(info);
      },
    },
  });

  const shed = buildShed();

  const running = await startTestHost({ features: [shed] });

  // A model reads the file chart as fle_chart.
  const shortIDs = {
    readShortID: (subject: SubjectRef) => Promise.resolve(`fle_${subject.id}`),
    resolve: (shortID: string) => {
      const file = shortID.startsWith('fle_') ? { type: 'files.file', id: shortID.slice(4) } : null;

      return Promise.resolve(file);
    },
  };

  createSurfaceHost({ host: { ...running.host, shortIDs }, words });

  return {
    show: (input: JsonValue, asked: { threadID?: string; count?: number } = {}) =>
      running.read(shed, (tx) =>
        readPictureAnswer(words, tx.wired, { input, threadID: 'home', count: 0, ...asked }),
      ),
  };
}

test('it shows a picture that the conversation may open', async () => {
  const ctx = await setupTest();
  const shown = await ctx.show({ file: 'fle_chart' });

  expect(shown).toStrictEqual({
    kind: 'done',
    answer: { ok: true, value: null },
    picture: { fileID: 'chart' },
  });
});

test.each([
  ['a file that is no picture', 'fle_sheet', {}, 'only a picture can be shown'],
  ['a file of another conversation', 'fle_chart', { threadID: 'shed' }, 'no such file'],
  ['a fifth picture', 'fle_chart', { count: 4 }, 'at most 4 pictures'],
])('it refuses %s', async (_what, file, asked, reason) => {
  const ctx = await setupTest();
  const shown = await ctx.show({ file }, asked);

  expect(shown).toStrictEqual({
    kind: 'refused',
    answer: { ok: false, kind: 'refused', reason: expect.stringContaining(reason) },
  });
});

test('it refuses the exact ID of a file, which a model never sees', async () => {
  const ctx = await setupTest();
  const shown = await ctx.show({ file: 'chart' });

  expect(shown).toStrictEqual({
    kind: 'refused',
    answer: {
      ok: false,
      kind: 'refused',
      reason: 'give the ID of a file, as nixie.scripts.show({ file })',
    },
  });
});

import { expect, test } from 'bun:test';
import type { ThreadFiles } from '@heynixie/files';
import { createFileReads } from './create-file-reads.ts';

function setupTest() {
  const ended: string[] = [];

  const files: Pick<ThreadFiles, 'readInfo' | 'readPicture'> = {
    readInfo: () => {
      ended.push('info');

      return Promise.resolve(null);
    },
    readPicture: () => {
      ended.push('picture');

      return Promise.resolve({ kind: 'missing' });
    },
  };

  const reads = createFileReads();

  return { ended, reads, words: reads.toWordsFiles(files), agent: reads.toAgentFiles(files) };
}

test('it runs the hook of a read for words once the file is read', async () => {
  const ctx = setupTest();

  ctx.reads.reading = () => {
    ctx.ended.push('hook');

    return Promise.resolve();
  };

  await ctx.words.readInfo('thread-1', 'file-1');

  expect(ctx.ended).toStrictEqual(['info', 'hook']);
});

test('it runs the hook of a picture once the picture is read', async () => {
  const ctx = setupTest();

  ctx.reads.picturing = () => {
    ctx.ended.push('hook');

    return Promise.resolve();
  };

  await ctx.agent.readPicture('thread-1', 'file-1', { longEdge: 10, maxBytes: 100 });

  expect(ctx.ended).toStrictEqual(['picture', 'hook']);
});

test('it fails each read for words while the reads are broken, and counts it', async () => {
  const ctx = setupTest();

  ctx.reads.isBroken = true;

  await expect(ctx.words.readInfo('thread-1', 'file-1')).rejects.toThrow(
    'the files table was busy',
  );

  expect(ctx.reads.failed).toBe(1);
});

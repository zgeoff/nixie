import { expect, test } from 'bun:test';
import { z } from 'zod';
import { dropPageFile } from './drop-page-file.ts';

test('it drops the file from a kept page and keeps its fields', () => {
  const clear = z.record(z.string(), z.json()).parse(JSON.parse('{"fileID":"file-1"}'));
  const payload = { note: 'fern' };

  expect(dropPageFile.up({ clear, payload })).toStrictEqual({ clear: {}, payload });
});

import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { makeCollectFileIDs } from './make-collect-file-ids.ts';
import { messageType } from './message-type.ts';

test('it finds the files a message names, however deep its type marks them', () => {
  const letter = z.object({ attached: z.array(field.file()), note: z.string() });
  const type = messageType({ value: z.object({ letters: z.array(letter), seal: field.file() }) });
  const collector = makeCollectFileIDs();

  collector.setTypes(new Map([['post.arrived', type]]));

  const found = collector.collect('post.arrived', {
    letters: [{ attached: ['a', 'b'], note: 'not-a-file' }],
    seal: 'c',
  });

  expect(found).toStrictEqual(['a', 'b', 'c']);
});

test('it finds none in a message whose type nothing declares', () => {
  const collector = makeCollectFileIDs();

  expect(collector.collect('post.gone', { seal: 'c' })).toStrictEqual([]);
});

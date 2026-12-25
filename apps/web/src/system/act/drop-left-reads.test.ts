import { expect, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { dropLeftReads } from './drop-left-reads.ts';

test('it removes the reads under the key that nothing shows, and keeps a shown one, one switched off and other keys', () => {
  const queryClient = new QueryClient();

  for (const queryKey of [
    ['beds', 'left'],
    ['beds', 'shown'],
    ['beds', 'off'],
    ['paths', 'left'],
  ]) {
    queryClient.setQueryData(queryKey, 'words');
  }

  new QueryObserver(queryClient, {
    queryKey: ['beds', 'shown'],
    staleTime: Number.POSITIVE_INFINITY,
  }).subscribe(() => {});

  new QueryObserver(queryClient, { queryKey: ['beds', 'off'], enabled: false }).subscribe(() => {});

  dropLeftReads(queryClient, ['beds']);

  const kept = queryClient
    .getQueryCache()
    .getAll()
    .map((query) => query.queryKey);

  expect(kept).toStrictEqual([
    ['beds', 'shown'],
    ['beds', 'off'],
    ['paths', 'left'],
  ]);
});

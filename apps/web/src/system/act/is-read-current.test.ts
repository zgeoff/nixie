import { expect, onTestFinished, test } from 'bun:test';
import { QueryClient, QueryObserver, onlineManager } from '@tanstack/react-query';
import { isReadCurrent } from './is-read-current.ts';

test.each([
  { name: 'worked', first: ['approval'], hasFailedSince: false, isCurrent: true },
  {
    name: 'failed after an earlier one worked',
    first: ['approval'],
    hasFailedSince: true,
    isCurrent: false,
  },
  { name: 'failed and none ever worked', first: undefined, hasFailedSince: true, isCurrent: true },
])('it answers $isCurrent for a watched read whose last try $name', async (row) => {
  const queryClient = new QueryClient();

  queryClient.setQueryData(['act', 'kernel.questions'], row.first);

  const observer = new QueryObserver(queryClient, {
    queryKey: ['act', 'kernel.questions'],
    queryFn: () =>
      row.hasFailedSince
        ? Promise.reject(new Error('out of reach'))
        : Promise.resolve(['approval']),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  onTestFinished(observer.subscribe(() => {}));

  await observer.refetch();

  expect(isReadCurrent(queryClient, ['act', 'kernel.questions'])).toBe(row.isCurrent);
});

test('it answers false for a watched read that waits to try again while the browser is offline', async () => {
  const queryClient = new QueryClient();

  queryClient.setQueryData(['act', 'kernel.questions'], ['approval']);

  const observer = new QueryObserver(queryClient, {
    queryKey: ['act', 'kernel.questions'],
    queryFn: () => Promise.resolve([]),
    staleTime: Number.POSITIVE_INFINITY,
  });

  onTestFinished(observer.subscribe(() => {}));

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  onlineManager.setOnline(false);

  await queryClient.invalidateQueries({ queryKey: ['act', 'kernel.questions'] });

  expect(isReadCurrent(queryClient, ['act', 'kernel.questions'])).toBeFalse();
});

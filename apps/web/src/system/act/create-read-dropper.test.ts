import { expect, onTestFinished, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { createReadDropper } from './create-read-dropper.ts';

function setupTest() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const dropper = createReadDropper(queryClient);

  onTestFinished(dropper.start());

  onTestFinished(() => {
    queryClient.clear();
  });

  return {
    queryClient,
    dropper,

    // shows a read on the page, and returns what takes it off
    show: (queryKey: readonly string[], queryFn: () => Promise<string>) =>
      new QueryObserver(queryClient, {
        queryKey,
        queryFn,
        staleTime: Number.POSITIVE_INFINITY,
      }).subscribe(() => {}),
  };
}

test('it removes the reads under the key that nothing shows, and keeps a shown one and other keys', () => {
  const ctx = setupTest();

  ctx.queryClient.setQueryData(['beds', 'left'], 'words');
  ctx.queryClient.setQueryData(['beds', 'shown'], 'words');
  ctx.queryClient.setQueryData(['paths', 'left'], 'words');

  onTestFinished(ctx.show(['beds', 'shown'], () => Promise.resolve('words')));

  ctx.dropper.dropOldReads(['beds']);

  const kept = ctx.queryClient
    .getQueryCache()
    .getAll()
    .map((query) => query.queryKey);

  expect(kept).toStrictEqual([
    ['beds', 'shown'],
    ['paths', 'left'],
  ]);
});

test('it removes a shown read once the page leaves it without a new answer', async () => {
  const ctx = setupTest();

  ctx.queryClient.setQueryData(['beds'], 'old words');

  const leave = ctx.show(['beds'], () => Promise.reject(new Error('the shed is locked')));

  onTestFinished(leave);

  ctx.dropper.dropOldReads(['beds']);

  await ctx.queryClient.invalidateQueries({ queryKey: ['beds'] });

  leave();

  await Promise.resolve();

  expect(ctx.queryClient.getQueryData(['beds'])).toBeUndefined();
});

test('it empties a shown read without a new answer when the next page takes it over at once', async () => {
  const ctx = setupTest();

  ctx.queryClient.setQueryData(['beds'], 'old words');

  const leave = ctx.show(['beds'], () => Promise.reject(new Error('the shed is locked')));

  onTestFinished(leave);

  ctx.dropper.dropOldReads(['beds']);

  await ctx.queryClient.invalidateQueries({ queryKey: ['beds'] });

  leave();
  onTestFinished(ctx.show(['beds'], () => Promise.reject(new Error('the shed is locked'))));

  await Promise.resolve();

  expect(ctx.queryClient.getQueryData(['beds'])).toBeUndefined();
});

test('it keeps a shown read that the page leaves after a new answer', async () => {
  const ctx = setupTest();

  ctx.queryClient.setQueryData(['beds'], 'old words');

  const leave = ctx.show(['beds'], () => Promise.resolve('new words'));

  onTestFinished(leave);

  ctx.dropper.dropOldReads(['beds']);

  await ctx.queryClient.invalidateQueries({ queryKey: ['beds'] });

  leave();

  await Promise.resolve();

  expect(ctx.queryClient.getQueryData<string>(['beds'])).toBe('new words');
});

test('it lets a page with its own live reader finish a pending request', async () => {
  const ctx = setupTest();
  const reply = Promise.withResolvers<string>();
  const queryKey = ['beds', 'north'];
  const options = { queryKey, meta: { hasLiveReader: true }, queryFn: () => reply.promise };

  const observer = new QueryObserver(ctx.queryClient, options);

  onTestFinished(observer.subscribe(() => {}));

  const pending = ctx.queryClient.query(options);

  ctx.dropper.dropOldReads(['beds']);
  reply.resolve('A row of lavender');

  await expect(pending).resolves.toBe('A row of lavender');
});

test.each([
  { title: 'empties a shown read that asks for it', isDropped: true, hides: true, kept: undefined },
  {
    title: 'keeps a shown read that does not ask',
    isDropped: true,
    hides: false,
    kept: 'old words',
  },
  { title: 'keeps a read that was not dropped', isDropped: false, hides: true, kept: 'old words' },
])('it $title when the next read fails', async (row) => {
  const ctx = setupTest();

  ctx.queryClient.setQueryData(['beds'], 'old words');

  const observer = new QueryObserver<string>(ctx.queryClient, {
    queryKey: ['beds'],
    queryFn: () => Promise.reject(new Error('the shed is locked')),
    staleTime: Number.POSITIVE_INFINITY,
    meta: { hidesOldOnFailure: row.hides },
  });

  onTestFinished(observer.subscribe(() => {}));

  if (row.isDropped) {
    ctx.dropper.dropOldReads(['beds']);
  }

  await ctx.queryClient.invalidateQueries({ queryKey: ['beds'] });

  const shown = observer.getCurrentResult();

  expect({ data: shown.data, isError: shown.isError }).toStrictEqual({
    data: row.kept,
    isError: true,
  });
});

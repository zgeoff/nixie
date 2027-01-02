import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { createRoute } from '@tanstack/react-router';
import { act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import type { WebModule } from '../modules/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../test-utils/render-live-pages.tsx';
import { render } from '../test-utils/render.tsx';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildSubjectNameKey } from './build-subject-name-key.ts';
import { useSubjectNameReads } from './use-subject-name-reads.ts';

function setupTest() {
  const watched = 'kernel.actors';
  const readName = mock<() => Promise<string | null>>();

  // reads something on every page, so a test can tell when the pages have heard an erase
  const useWatchedRead = () => {
    useQuery(buildOperationQuery(useNixieClient(), watched, {}));
  };

  const Bed = (): ReactNode => {
    const [name] = useSubjectNameReads([{ type: 'garden.bed', id: 'bed-1' }]);

    useWatchedRead();

    return (
      <p>
        {name?.isSettled === true ? 'Settled' : 'Loading'}: {name?.text}
      </p>
    );
  };

  const Gate = (): ReactNode => {
    useWatchedRead();

    return <p>The gate</p>;
  };

  const module: WebModule<string> = {
    name: 'garden',
    routes: (root) => [
      createRoute({ getParentRoute: () => root, path: '/bed', component: Bed }),
      createRoute({ getParentRoute: () => root, path: '/gate', component: Gate }),
    ],
    watches: [{ eventKindPrefix: 'events.erased', operations: [watched] }],
    subjects: { types: ['garden.bed'], name: readName },
  };

  return { watched, readName, module, Bed, stub: buildStubNixie({ 'kernel.actors': [] }) } as const;
}

test('it never shows the name of a subject that was forgotten while you were on another page', async () => {
  const ctx = setupTest();
  const second = Promise.withResolvers<string | null>();

  ctx.readName.mockResolvedValueOnce('the tomato bed').mockReturnValue(second.promise);

  const rendered = renderLivePages({ stub: ctx.stub, module: ctx.module, path: '/bed' });

  await rendered.findByText('Settled: the tomato bed');

  await act(() => rendered.router.navigate({ to: '/gate' }));

  await rendered.findByText('The gate');
  await rendered.readAgainAfterErase(ctx.watched);

  await act(() => rendered.router.navigate({ to: '/bed' }));

  const whileReading = await rendered.findByText(/garden\.bed bed-1|the tomato bed/u);

  expect(whileReading.textContent).toBe('Loading: garden.bed bed-1');
});

test('it settles on the type and ID of a subject when the first name read of a later visit fails', async () => {
  const ctx = setupTest();

  ctx.readName
    .mockResolvedValueOnce('the tomato bed')
    .mockRejectedValue(new Error('the shed is locked'));

  const rendered = renderLivePages({ stub: ctx.stub, module: ctx.module, path: '/bed' });

  await rendered.findByText('Settled: the tomato bed');

  await act(() => rendered.router.navigate({ to: '/gate' }));

  await rendered.findByText('The gate');
  await rendered.readAgainAfterErase(ctx.watched);

  await act(() => rendered.router.navigate({ to: '/bed' }));

  await expect(rendered.findByText('Settled: garden.bed bed-1')).resolves.toBeInTheDocument();
});

test('it never shows the name of a forgotten subject on a later visit when the page could not read it again after the forget', async () => {
  const ctx = setupTest();

  ctx.readName
    .mockResolvedValueOnce('the tomato bed')
    .mockRejectedValue(new Error('the shed is locked'));

  const rendered = renderLivePages({ stub: ctx.stub, module: ctx.module, path: '/bed' });

  await rendered.findByText('Settled: the tomato bed');
  await rendered.readAgainAfterErase(ctx.watched);

  await waitFor(() => {
    expect(ctx.readName).toHaveBeenCalledTimes(2);
  });

  await act(() => rendered.router.navigate({ to: '/gate' }));

  await rendered.findByText('The gate');

  await act(() => rendered.router.navigate({ to: '/bed' }));

  await expect(rendered.findByText(/garden\.bed bed-1|the tomato bed/u)).resolves.toHaveTextContent(
    'garden.bed bed-1',
  );
});

test('it drops the answer of a name read that comes after the forget and before the new read', async () => {
  const ctx = setupTest();
  const early = Promise.withResolvers<string | null>();
  const next = Promise.withResolvers<string | null>();

  ctx.readName.mockReturnValueOnce(early.promise).mockReturnValue(next.promise);

  const rendered = renderLivePages({ stub: ctx.stub, module: ctx.module, path: '/bed' });

  await rendered.findByText('Loading: garden.bed bed-1');
  await rendered.pushErase();

  await act(async () => {
    early.resolve('the tomato bed');

    await early.promise;
  });

  await rendered.readAgainAfterErase(ctx.watched);

  await waitFor(() => {
    expect(ctx.readName).toHaveBeenCalledTimes(2);
  });

  expect(rendered.getByText(/garden\.bed bed-1|the tomato bed/u)).toHaveTextContent(
    'Loading: garden.bed bed-1',
  );
});

test('it drops the late answer of a name read that went out before the forget', async () => {
  const ctx = setupTest();
  const early = Promise.withResolvers<string | null>();

  ctx.readName.mockReturnValueOnce(early.promise).mockResolvedValue(null);

  const rendered = renderLivePages({ stub: ctx.stub, module: ctx.module, path: '/bed' });

  await rendered.findByText('Loading: garden.bed bed-1');
  await rendered.readAgainAfterErase(ctx.watched);

  await act(async () => {
    early.resolve('the tomato bed');

    await early.promise;
  });

  await expect(rendered.findByText('Settled: garden.bed bed-1')).resolves.toBeInTheDocument();
});

test('it keeps the name of a subject when reading it again fails', async () => {
  const ctx = setupTest();

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const queryKey = [...buildSubjectNameKey('garden.bed'), 'bed-1'];
  const Bed = ctx.Bed;

  ctx.readName
    .mockResolvedValueOnce('the tomato bed')
    .mockRejectedValue(new Error('the shed is locked'));

  // shows when the page has drawn the failure
  const Failure = (): ReactNode =>
    useQuery({ queryKey, enabled: false }).isError ? 'Not read again' : null;

  const rendered = render(
    <QueryClientProvider client={client}>
      <Bed />
      <Failure />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie, modules: [ctx.module] },
  );

  await rendered.findByText('Settled: the tomato bed');

  await act(() => client.invalidateQueries({ queryKey }));

  await rendered.findByText('Not read again');

  expect(rendered.getByText('Settled: the tomato bed')).toBeVisible();
});

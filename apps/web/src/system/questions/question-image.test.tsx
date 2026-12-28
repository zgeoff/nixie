import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { burstQuietMs } from '../live/create-burst-gatherer.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../test-utils/build-stub-page.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { render } from '../test-utils/render.tsx';
import { QuestionImage } from './question-image.tsx';

function setupTest() {
  const streams = buildLiveStreams();
  const page = buildStubPage();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'files.open': { name: 'plan', mediaType: 'application/pdf', bytes: 1_258_291 },
  });

  return {
    ...stub,
    streams,
    page,
    timer,
    renderCards: (openFile: typeof stub.nixie.client.openFile) =>
      render(
        <LiveProvider onRefused={() => {}}>
          <QuestionImage
            field={{
              label: 'File',
              file: { type: 'files.file', id: 'file-1' },
              facts: { name: 'beds.png', type: 'image/png' },
            }}
          />
          <QuestionImage
            field={{
              label: 'File',
              file: { type: 'files.file', id: 'file-2' },
              facts: { name: 'peas.png', type: 'image/png' },
            }}
          />
        </LiveProvider>,
        {
          nixie: {
            ...stub.nixie,
            page: page.view,
            startTimer: timer.startTimer,
            client: { ...stub.nixie.client, follow: streams.clientFollow, openFile },
          },
        },
      ),

    // Answers the bytes of every file with this picture.
    renderPicture: (field: Parameters<typeof QuestionImage>[0]['field']) =>
      render(<QuestionImage field={field} />, {
        nixie: {
          ...stub.nixie,
          client: {
            ...stub.nixie.client,
            openFile: () =>
              Promise.resolve({
                kind: 'opened',
                file: new File(['x'], 'beds.png', { type: 'image/png' }),
              }),
          },
        },
      }),
  };
}

test('it drops only the erased picture and reads its size again without the files page', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderCards(() =>
    Promise.resolve({
      kind: 'opened',
      file: new File(['x'], 'plot.png', { type: 'image/png' }),
    }),
  );

  await rendered.findByText('beds.png (1.2 MiB)', { exact: false });
  await rendered.findByRole('img', { name: 'beds.png (image/png)' });

  const other = await rendered.findByRole('img', { name: 'peas.png (image/png)' });

  const before = other.getAttribute('src');

  ctx.updateResult('files.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-file' },
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'files.file', id: 'file-1' },
    }),
  });

  await rendered.findByText('A stored file', { exact: false });

  expect(rendered.container).not.toHaveTextContent('beds.png');
  expect(rendered.queryByRole('img', { name: /beds.png/u })).toBeNull();

  ctx.timer.advance(burstQuietMs);

  await waitFor(() => {
    expect(ctx.calls.filter((call) => call.operation === 'files.open')).toHaveLength(3);
  });

  expect(rendered.getAllByRole('img').map((image) => image.getAttribute('src'))).toStrictEqual([
    before,
  ]);
});

test('it clears pictures on reconnect while the replacement reads are pending', async () => {
  const ctx = setupTest();
  const pending = Promise.withResolvers<{ kind: 'missing' }>();
  const reads: string[] = [];

  const rendered = ctx.renderCards((fileID) => {
    reads.push(fileID);

    return reads.length > 2
      ? pending.promise
      : Promise.resolve({
          kind: 'opened' as const,
          file: new File(['x'], 'plot.png', { type: 'image/png' }),
        });
  });

  await rendered.findByText('beds.png (1.2 MiB)', { exact: false });
  await rendered.findByRole('img', { name: 'beds.png (image/png)' });
  await rendered.findByRole('img', { name: 'peas.png (image/png)' });

  act(ctx.page.hide);

  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  ctx.streams.opened[1]?.push({ kind: 'opened', headSeq: 3, feedID: 'feed-2' });

  await waitFor(() => {
    expect(rendered.queryAllByRole('img')).toStrictEqual([]);
  });

  pending.resolve({ kind: 'missing' });

  expect(reads.toSorted()).toStrictEqual(['file-1', 'file-1', 'file-2', 'file-2']);
});

test('it shows a file by its name and its size', async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionImage
      field={{
        label: 'File',
        file: { type: 'files.file', id: 'file-1' },
        facts: { name: 'plan.pdf', type: 'application/pdf' },
      }}
    />,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('plan.pdf (1.2 MiB)');

  expect(ctx.calls.at(-1)).toStrictEqual({ operation: 'files.open', input: { file: 'file-1' } });
});

test('it shows a file by its name and its type when nixie gives no size', async () => {
  const ctx = setupTest();

  ctx.updateResult('files.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-file' },
  });

  const rendered = render(
    <QuestionImage
      field={{
        label: 'File',
        file: { type: 'files.file', id: 'file-1' },
        facts: { name: 'plan.pdf', type: 'application/pdf' },
      }}
    />,
    { nixie: ctx.nixie },
  );

  await expect(rendered.findByText('plan.pdf (application/pdf)')).resolves.toBeInTheDocument();
});

test('it shows a picture with its name and its size below', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderPicture({
    label: 'File',
    file: { type: 'files.file', id: 'file-1' },
    facts: { name: 'beds.png', type: 'image/png' },
  });

  await rendered.findByRole('img', { name: 'beds.png (image/png)' });

  await expect(rendered.findByText('beds.png (1.2 MiB)')).resolves.toBeInTheDocument();
});

test('it shows a picture that an action points at with no words below', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderPicture({
    label: 'Screen',
    file: { type: 'files.file', id: 'file-1' },
    facts: { name: 'beds.png', type: 'image/png' },
    point: { x: 0.5, y: 0.25 },
  });

  await rendered.findByRole('img', { name: 'beds.png (image/png), at the point 0.5, 0.25' });

  expect(rendered.container.textContent).toBe('');
});

import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { resolveObjectURL } from 'node:buffer';
import type { OpenedFile, OutputOf } from '@heynixie/contract';
import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { useState } from 'react';
import invariant from 'tiny-invariant';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import type { WebModule } from '../../system/modules/types.ts';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { reconnectBrowser } from '../../system/test-utils/reconnect-browser.ts';
import { registerStubIntersectionObserver } from '../../system/test-utils/register-stub-intersection-observer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { filesModule } from './files-module.tsx';
import { FilesPage } from './files-page.tsx';
import type { FilesPageProps } from './files-page.tsx';
import { RecentFiles } from './recent-files.tsx';
import type { FileKind } from './types.ts';

type FileFacts = OutputOf<'files.list'>['files'][number];

function setupTest() {
  const view = registerStubIntersectionObserver();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'files.list': { files: [], next: null },
    'code.read-sent': { sent: [] },
    'kernel.forget': { erasedEvents: 1 },
  });

  const openFile = mock<(file: string) => Promise<OpenedFile>>(() =>
    Promise.resolve({ kind: 'missing' }),
  );

  const openThumbnail = mock<(file: string) => Promise<OpenedFile>>(() =>
    Promise.resolve({ kind: 'opened', file: new File(['x'], 'small.webp') }),
  );

  const gardenModule: WebModule<string> = {
    name: 'garden',
    describeFile: () => Promise.resolve({ label: 'From the garden', to: '/garden' }),
  };

  // stands for a module that wrote some of the files
  const runsModule: WebModule<string> = {
    name: 'runs',
    subjects: { types: ['code.run'], name: () => Promise.resolve(null) },
    describeFile: (file) => {
      const origin =
        file.madeWith?.type === 'code.run'
          ? {
              label: 'A code run wrote it',
            }
          : null;

      return Promise.resolve(origin);
    },
    markFiles: async (files, read) => {
      const listed = await read('code.read-sent', { fileIDs: files.map((file) => file.file) });

      return new Map(listed.sent.map((fileID) => [fileID, 'Sent to you']));
    },
  };

  const onKind = mock<(kind: FileKind | undefined) => void>();

  // stands for the address, which holds the filter
  const AddressedPage = (props: Pick<FilesPageProps, 'kind'>) => {
    const [kind, setKind] = useState(props.kind);

    return (
      <FilesPage
        kind={kind}
        onKind={(next) => {
          onKind(next);
          setKind(next);
        }}
      />
    );
  };

  return {
    ...stub,
    renderRecent: () =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <RecentFiles />
        </LiveProvider>,
        {
          nixie: {
            ...stub.nixie,
            startTimer: timer.startTimer,
            client: { ...stub.nixie.client, follow: streams.clientFollow, openFile },
          },
          modules: [filesModule],
        },
      ),
    view,
    timer,
    openFile,

    // Tells the page of so many erases.
    pushErases: (count: number, id = 'subject-1') => {
      for (let index = 0; index < count; index += 1) {
        streams.opened[0]?.push({
          kind: 'event',
          event: buildMockWireEvent({
            eventKind: 'events.erased',
            subject: { type: 'files.file', id },
          }),
        });
      }
    },

    // Tells the page that the bytes of a forgotten file went.
    pushRemoval: () => {
      streams.opened[0]?.push({
        kind: 'event',
        event: buildMockWireEvent({ eventKind: 'files.removed' }),
      });
    },
    countLists: () => stub.calls.filter((call) => call.operation === 'files.list').length,

    listTiles: (rendered: ReturnType<typeof renderWithRouter>) =>
      rendered.queryAllByRole('listitem').map((tile) => tile.getAttribute('aria-label')),
    openThumbnail,
    onKind,

    // Scrolls the one picture of the page into view, and waits for its button.
    showPicture: async (rendered: ReturnType<typeof renderWithRouter>) => {
      const waiting = await rendered.findByText('Loading…');

      view.setIntersecting(waiting, true);

      return rendered.findByRole('button', { name: /^Open .* full size$/u });
    },
    buildFile: (file: string, facts: Partial<FileFacts> = {}): FileFacts => ({
      file,
      name: `${file}.csv`,
      mediaType: 'text/csv',
      bytes: 2048,
      durationMs: null,
      savedAtMs: 0,
      feature: 'code',
      threadID: 'conversation',
      madeWith: { type: 'code.run', id: 'run-1' },
      ...facts,
    }),
    renderPage: (
      kind?: FileKind,
      modules: readonly WebModule<string>[] = [gardenModule, filesModule, runsModule],
    ) =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <AddressedPage kind={kind} />
        </LiveProvider>,
        {
          nixie: {
            ...stub.nixie,
            startTimer: timer.startTimer,
            client: {
              ...stub.nixie.client,
              follow: streams.clientFollow,
              openFile: (file, options) =>
                options?.size === 'thumbnail' ? openThumbnail(file) : openFile(file),
            },
          },
          modules,
        },
      ),
  };
}

test('it switches between list and grid without losing a search, reading bytes or exposing run actions', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('plan'), ctx.buildFile('seed')],
    next: null,
  });

  const page = ctx.renderPage(undefined, [
    {
      name: 'garden',
      subjects: { types: ['code.run'], name: () => Promise.resolve(null) },
      SourceControl: () => <button type="button">Forget run</button>,
    },
  ]);

  await page.findByRole('listitem', { name: 'plan.csv' });

  expect(page.queryByRole('button', { name: 'Images' })).toBeNull();
  expect(page.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');

  await user.type(page.getByRole('searchbox', { name: 'Find a file' }), 'plan');
  await user.click(page.getByRole('button', { name: 'Grid' }));

  expect(page.getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true');
  expect(ctx.listTiles(page)).toStrictEqual(['plan.csv']);
  expect(ctx.countLists()).toBe(1);
  expect(ctx.openFile).not.toHaveBeenCalled();
  expect(page.queryByText('Forget run')).toBeNull();

  await user.click(page.getByRole('button', { name: 'Actions for plan.csv' }));

  expect(page.getByRole('menuitem', { name: 'Forget' })).toBeVisible();
});

test('it shows the name, type, size and origin of a file', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const rendered = ctx.renderPage();

  const tile = await rendered.findByRole('listitem', { name: 'plan.csv' });

  await rendered.findByRole('link', { name: 'View source' });
  await rendered.findByText(/A code run wrote it/u);

  expect(tile).toHaveTextContent('plan.csv');
  expect(tile).toHaveTextContent('csv · 2.0 KiB');
  expect(tile).toHaveTextContent('From the garden');
  expect(tile).toHaveTextContent('A code run wrote it');
});

test('it offers the supplied source link and keeps the thread title as context', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const page = ctx.renderPage(undefined, [
    {
      name: 'desk',
      area: 'Yap',
      describeFile: () =>
        Promise.resolve({ label: 'From “Greenhouse”', to: '/threads/garden', hash: 'planting' }),
    },
  ]);

  const link = await page.findByRole('link', { name: 'View in Yap' });

  expect(link).toHaveAttribute('href', '/threads/garden#planting');
  expect(page.getByText('From “Greenhouse”')).toBeVisible();
});

test('it lets you forget a file while its origin is loading', async () => {
  const ctx = setupTest();
  const answer = Promise.withResolvers<{ label: string }>();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const rendered = ctx.renderPage(undefined, [
    { name: 'slow', describeFile: () => answer.promise },
  ]);

  const forget = await rendered.findByRole('button', { name: /^Actions for /u });

  const user = userEvent.setup();

  await user.click(forget);

  expect(rendered.getByRole('menuitem', { name: 'Forget' })).toBeEnabled();

  answer.resolve({ label: 'A slow run wrote it' });

  await rendered.findByText('A slow run wrote it');
});

test('it says nothing of a code run on a file that came with a message', async () => {
  const ctx = setupTest();
  const madeWith = { type: 'threads.message', id: 'message-1' };

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan', { madeWith })], next: null });

  const rendered = ctx.renderPage();

  const tile = await rendered.findByRole('listitem', { name: 'plan.csv' });

  expect(tile).not.toHaveTextContent('A code run wrote it');
});

test('it marks each file that was sent to you, and asks once for each page', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('plan'), ctx.buildFile('costs')],
    next: null,
  });

  ctx.updateValue('code.read-sent', { sent: ['costs'] });

  const rendered = ctx.renderPage();

  await rendered.findByText('Sent to you');

  expect(rendered.getByRole('listitem', { name: 'costs.csv' })).toHaveTextContent('Sent to you');
  expect(rendered.getByRole('listitem', { name: 'plan.csv' })).not.toHaveTextContent('Sent to you');

  expect(ctx.calls.filter((call) => call.operation === 'code.read-sent')).toStrictEqual([
    { operation: 'code.read-sent', input: { fileIDs: ['plan', 'costs'] } },
  ]);
});

test.each<{ kind?: FileKind; input: unknown; empty: string }>([
  {
    input: { limit: 30 },
    empty:
      'No files yet. Files appear here when nixie runs code that writes them, copies one off the computer or saves an attachment.',
  },
  { kind: 'image', input: { limit: 30, kind: 'image' }, empty: 'No images match.' },
  { kind: 'other', input: { limit: 30, kind: 'other' }, empty: 'No other files match.' },
])('it asks for $input and says "$empty" when none is there', async (row) => {
  const ctx = setupTest();
  const rendered = ctx.renderPage(row.kind);

  await rendered.findByText(row.empty);

  expect(ctx.calls).toStrictEqual([{ operation: 'files.list', input: row.input }]);
});

test.each(['image', 'other'] as const)('it clears a bookmarked %s filter', async (kind) => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.renderPage(kind);

  const show = await rendered.findByRole('button', { name: 'Show all files' });

  await user.click(show);

  expect(ctx.onKind).toHaveBeenCalledExactlyOnceWith(undefined);
});

test('it keeps the files on screen while the whole list loads after you clear a filter', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const rendered = ctx.renderPage('other');

  const tile = await rendered.findByRole('listitem', { name: 'plan.csv' });

  const gate = ctx.hold('files.list');

  ctx.updateValue('files.list', { files: [], next: null });

  await user.click(rendered.getByRole('button', { name: 'Show all files' }));

  await waitFor(() => {
    expect(ctx.countLists()).toBe(2);
  });

  expect({
    isShown: tile.isConnected,
    isEmpty: rendered.queryByText(/No files yet/u) !== null,
  }).toStrictEqual({ isShown: true, isEmpty: false });

  gate.resolve();

  await rendered.findByText(/No files yet/u);

  expect(tile).not.toBeInTheDocument();
});

test('it says that the files are of an earlier filter when the whole list does not load', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const rendered = ctx.renderPage('other');

  const tile = await rendered.findByRole('listitem', { name: 'plan.csv' });

  ctx.updateResult('files.list', { kind: 'unreachable', operation: 'files.list' });

  await user.click(rendered.getByRole('button', { name: 'Show all files' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The files did not load. These are still the earlier results.');
  expect(tile).toBeVisible();
});

test('it explains what stays before you forget a file', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const rendered = ctx.renderPage();

  await rendered.findByText(/A code run wrote it/u);
  await user.click(rendered.getByRole('button', { name: /^Actions for /u }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  expect(rendered.getByRole('dialog', { name: 'Forget this file?' })).toHaveTextContent(
    'Other records and past conversations stay.',
  );

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const line = await rendered.findByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it loads a thumbnail once the tile is seen, and opens the full size on a press', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['x'], 'bed.png') });

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  await rendered.findByText('Loading…');

  const unseen = {
    reads: ctx.openThumbnail.mock.calls.length,
    open: rendered.queryByRole('button', { name: /^Open/u }),
  };

  const open = await ctx.showPicture(rendered);

  await user.click(open);

  const viewer = await rendered.findByRole('dialog', { name: 'bed.png' });

  expect(viewer).toBeVisible();

  expect({
    unseen,
    small: ctx.openThumbnail.mock.calls,
    full: ctx.openFile.mock.calls,
  }).toStrictEqual({ unseen: { reads: 0, open: null }, small: [['bed']], full: [['bed']] });
});

test('it releases the thumbnail and full picture of an erased file before the list reloads', async () => {
  const ctx = setupTest();

  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['x'], 'bed.png') });

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const open = await ctx.showPicture(rendered);

  await userEvent.click(open);
  await rendered.findByRole('dialog', { name: 'bed.png' });

  const urls = [...rendered.baseElement.querySelectorAll('img')].map((image) => image.src);
  const before = urls.map((url) => resolveObjectURL(url));

  ctx.pushErases(1, 'bed');

  await waitFor(() => {
    expect(urls.map((url) => resolveObjectURL(url))).toStrictEqual([undefined, undefined]);
  });

  expect({
    distinctURLs: new Set(urls).size,
    before,
    images: rendered.baseElement.querySelectorAll('img').length,
    lists: ctx.countLists(),
  }).toStrictEqual({
    distinctURLs: 2,
    before: [expect.any(Blob), expect.any(Blob)],
    images: 0,
    lists: 1,
  });
});

test('it offers nothing to open for an image that has no thumbnail', async () => {
  const ctx = setupTest();

  ctx.openThumbnail.mockResolvedValue({ kind: 'missing' });

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const waiting = await rendered.findByText('Loading…');

  ctx.view.setIntersecting(waiting, true);

  await waitFor(() => {
    expect(rendered.queryByText('Loading…')).toBeNull();
  });

  expect(rendered.queryByRole('button', { name: /^Open/u })).toBeNull();
});

test('it opens the full size from the keyboard', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['x'], 'bed.png') });

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const open = await ctx.showPicture(rendered);

  rendered.getByRole('combobox', { name: 'Sort files' }).focus();

  await user.tab();

  const isFocused = document.activeElement === open;

  await user.keyboard('{Enter}');

  const viewer = await rendered.findByRole('dialog', { name: 'bed.png' });

  expect(isFocused).toBeTrue();
  expect(viewer).toBeVisible();
});

test('it closes the full size on a press', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['x'], 'bed.png') });

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const open = await ctx.showPicture(rendered);

  await user.click(open);

  const close = await rendered.findByRole('button', { name: 'Close' });

  await user.click(close);

  expect(rendered.queryByRole('dialog')).toBeNull();
  expect(open).toHaveFocus();
});

test.each<[string, () => Promise<OpenedFile>]>([
  ['the network dropped', () => Promise.reject(new Error('the network dropped'))],
  ['nixie answered that it is missing', () => Promise.resolve({ kind: 'missing' })],
])('it reads an image again on the next press after %s', async (_what, answer) => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.openFile.mockImplementationOnce(answer);
  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['x'], 'bed.png') });

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const open = await ctx.showPicture(rendered);

  await user.click(open);
  await rendered.findByText('The image did not open.');
  await user.click(open);

  await expect(rendered.findByRole('dialog', { name: 'bed.png' })).resolves.toBeVisible();
});

test('it lists the files without a mark when it cannot tell which were sent to you', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  ctx.updateResult('code.read-sent', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const rendered = ctx.renderPage();

  const tile = await rendered.findByRole('listitem', { name: 'plan.csv' });

  await waitFor(() => {
    expect(ctx.calls.map((call) => call.operation)).toContain('code.read-sent');
  });

  expect(tile).not.toHaveTextContent('Sent to you');
  expect(rendered.queryByRole('alert')).toBeNull();
});

test.each([
  ['an SVG', { name: 'bed.svg', mediaType: 'image/svg+xml' }],
  ['a table', { name: 'bed.csv', mediaType: 'text/csv' }],
  ['an unknown file type', { name: 'seed.png', mediaType: 'application/octet-stream' }],
])('it offers %s as a download alone', async (_case, facts) => {
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('bed', facts)], next: null });

  const rendered = ctx.renderPage();

  await rendered.findByRole('button', { name: `Download ${facts.name}` });

  expect(rendered.queryByRole('button', { name: /^Open/u })).toBeNull();
});

test('it says why the files did not load, and loads them on a press', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateResult('files.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const rendered = ctx.renderPage();

  const alert = await rendered.findByRole('alert');

  const failed = alert.textContent;
  const empty = rendered.queryByText(/No files yet/u);

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  await user.click(rendered.getByRole('button', { name: 'Try again' }));
  await rendered.findByRole('listitem', { name: 'plan.csv' });

  expect({ failed, empty, alert: rendered.queryByRole('alert') }).toStrictEqual({
    failed: 'The files did not load. It failed when it ran: the store is full.',
    empty: null,
    alert: null,
  });
});

test('it keeps the button for older files on a page that lists none, and says nothing of no files', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [], next: 41 });

  const rendered = ctx.renderPage();

  await expect(
    rendered.findByRole('button', { name: 'Show older files' }),
  ).resolves.toBeInTheDocument();

  expect(rendered.queryByText(/No files yet/u)).toBeNull();
});

test('it discards a download that finishes after the file was erased', async () => {
  const ctx = setupTest();
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);

  onTestFinished(() => {
    click.mockRestore();
  });

  const pending = Promise.withResolvers<OpenedFile>();

  ctx.openFile.mockReturnValue(pending.promise);
  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const rendered = ctx.renderPage();

  const button = await rendered.findByRole('button', { name: 'Download plan.csv' });

  await userEvent.click(button);

  await waitFor(() => {
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  ctx.pushErases(1, 'plan');

  await waitFor(() => {
    expect(button).not.toBeInTheDocument();
  });

  pending.resolve({ kind: 'opened', file: new File(['pea,3'], 'plan.csv') });

  await pending.promise;

  expect(click).not.toHaveBeenCalled();
});

test('it downloads a file under its name through a link that holds a blob', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);

  onTestFinished(() => {
    click.mockRestore();
  });

  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['pea,3'], 'plan.csv') });
  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const rendered = ctx.renderPage();

  const download = await rendered.findByRole('button', { name: 'Download plan.csv' });

  await user.click(download);

  await waitFor(() => {
    expect(click).toHaveBeenCalledTimes(1);
  });

  expect(click.mock.contexts).toStrictEqual([
    expect.objectContaining({ download: 'plan.csv', href: expect.stringMatching(/^blob:/u) }),
  ]);

  expect(ctx.openFile.mock.calls).toStrictEqual([['plan']]);
});

test.each<[string, () => Promise<OpenedFile>, string]>([
  [
    'was forgotten meanwhile',
    () =>
      Promise.resolve({
        kind: 'refused',
        result: { kind: 'refused', refusal: { kind: 'no-file' } },
      }),
    'The file is gone.',
  ],
  ['has no bytes left', () => Promise.resolve({ kind: 'missing' }), 'The download did not finish.'],
  [
    'lost its connection',
    () => Promise.reject(new Error('the network dropped')),
    'The download did not finish.',
  ],
])('it says so when a download %s', async (_case, answer, sentence) => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.openFile.mockImplementation(answer);
  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const rendered = ctx.renderPage();

  const download = await rendered.findByRole('button', { name: 'Download plan.csv' });

  await user.click(download);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(sentence);
});

test('it says that the file is gone when an image was forgotten before it opened', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.openFile.mockResolvedValue({
    kind: 'refused',
    result: { kind: 'refused', refusal: { kind: 'no-file' } },
  });

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const open = await ctx.showPicture(rendered);

  await user.click(open);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The file is gone.');
});

test('it loads the older files after the last one when the end of the list scrolls into view', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: 41 });

  const rendered = ctx.renderPage();

  const button = await rendered.findByRole('button', { name: 'Show older files' });

  ctx.updateValue('files.list', { files: [ctx.buildFile('costs')], next: null });

  invariant(button.parentElement !== null, 'the end of the list holds the button');

  ctx.view.setIntersecting(button.parentElement, true);

  await rendered.findByRole('listitem', { name: 'costs.csv' });

  const names = rendered.getAllByRole('listitem').map((tile) => tile.getAttribute('aria-label'));
  const lists = ctx.calls.filter((call) => call.operation === 'files.list');

  expect(names).toStrictEqual(['plan.csv', 'costs.csv']);
  expect(lists.map((call) => call.input)).toStrictEqual([{ limit: 30 }, { limit: 30, after: 41 }]);
  expect(rendered.queryByRole('button', { name: 'Show older files' })).toBeNull();
});

test('it loads the older files after the last one on a press', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: 41 });

  const rendered = ctx.renderPage();

  const button = await rendered.findByRole('button', { name: 'Show older files' });

  ctx.updateValue('files.list', { files: [ctx.buildFile('costs')], next: null });

  await user.click(button);
  await rendered.findByRole('listitem', { name: 'costs.csv' });

  const names = rendered.getAllByRole('listitem').map((tile) => tile.getAttribute('aria-label'));
  const lists = ctx.calls.filter((call) => call.operation === 'files.list');

  expect(names).toStrictEqual(['plan.csv', 'costs.csv']);
  expect(lists.map((call) => call.input)).toStrictEqual([{ limit: 30 }, { limit: 30, after: 41 }]);
  expect(rendered.queryByRole('button', { name: 'Show older files' })).toBeNull();
});

test('it waits for a press after the older files did not load, and keeps the files it has', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: 41 });

  const rendered = ctx.renderPage();

  const button = await rendered.findByRole('button', { name: 'Show older files' });

  ctx.updateResult('files.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  invariant(button.parentElement !== null, 'the end of the list holds the button');

  ctx.view.setIntersecting(button.parentElement, true);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The older files did not load.');
  expect(rendered.getByRole('listitem', { name: 'plan.csv' })).toBeVisible();
  expect(ctx.calls.filter((call) => call.operation === 'files.list')).toHaveLength(2);
});

test('it loads the older files on a press after they did not load', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: 41 });

  const rendered = ctx.renderPage();

  const button = await rendered.findByRole('button', { name: 'Show older files' });

  ctx.updateResult('files.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await user.click(button);
  await rendered.findByRole('alert');

  ctx.updateValue('files.list', { files: [ctx.buildFile('costs')], next: null });

  await user.click(rendered.getByRole('button', { name: 'Show older files' }));

  await expect(rendered.findByRole('listitem', { name: 'costs.csv' })).resolves.toBeInTheDocument();
});

test('it takes only the selected tile away at once, and reads the list once for the burst of erases', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const madeWith = { type: 'code.run', id: 'run-2' };

  const files = [
    ctx.buildFile('plan'),
    ctx.buildFile('costs'),
    ctx.buildFile('beds', { madeWith }),
  ];

  ctx.updateValue('files.list', { files, next: null });

  const rendered = ctx.renderPage();

  const [forget] = await rendered.findAllByRole('button', { name: /^Actions for /u });

  invariant(forget !== undefined, 'each file has a forget button');

  await user.click(forget);

  const item = rendered.getByRole('menuitem', { name: 'Forget' });

  await waitFor(() => {
    expect(item).toBeEnabled();
  });

  await user.click(item);

  expect(rendered.getByRole('dialog', { name: 'Forget this file?' })).toHaveTextContent(
    'Other records and past conversations stay.',
  );

  const before = ctx.countLists();

  // The list still answers as before the forget, so only the page itself can take the tile away.
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(ctx.listTiles(rendered)).toStrictEqual(['costs.csv', 'beds.csv']);
  });

  const readsBeforeBurst = ctx.countLists() - before;

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('seeds', { madeWith }), ctx.buildFile('beds', { madeWith })],
    next: null,
  });

  ctx.pushErases(145);

  await waitFor(() => {
    ctx.timer.advance(burstQuietMs);

    expect(ctx.listTiles(rendered)).toStrictEqual(['seeds.csv', 'beds.csv']);
  });

  expect({ readsBeforeBurst, reads: ctx.countLists() - before }).toStrictEqual({
    readsBeforeBurst: 0,
    reads: 1,
  });
});

test('it leaves recent files out of the window once it knows there are none', async () => {
  const ctx = setupTest();

  ctx.updateResult('files.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const rendered = ctx.renderRecent();

  const retry = await rendered.findByRole('button', { name: 'Try again' });

  ctx.updateValue('files.list', { files: [], next: null });

  await userEvent.click(retry);

  await waitFor(() => {
    expect(rendered.queryByRole('region', { name: 'Recent files' })).toBeNull();
  });
});

test('it keeps the recent files header and archive link when the read fails', async () => {
  const ctx = setupTest();

  ctx.updateResult('files.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const rendered = ctx.renderRecent();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(/^The recent files did not load\./u);
  expect(rendered.getByRole('button', { name: 'Try again' })).toBeEnabled();
  expect(alert.closest('details')).toHaveAttribute('open');
  expect(rendered.getByRole('link', { name: 'All files' })).toHaveAttribute('href', '/files');
});

test('it downloads a recent file from the row and retains the picture preview', async () => {
  const ctx = setupTest();
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);

  onTestFinished(() => {
    click.mockRestore();
  });

  ctx.updateValue('files.list', {
    files: [
      ctx.buildFile('plan'),
      ctx.buildFile('map', { name: 'map.png', mediaType: 'image/png' }),
    ],
    next: null,
  });

  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['pea,3'], 'plan.csv') });

  const page = ctx.renderRecent();

  const download = await page.findByRole('button', { name: 'Download plan.csv' });

  expect(page.getByRole('button', { name: 'map.png' })).toHaveAttribute('aria-expanded', 'false');
  expect(ctx.openFile).not.toHaveBeenCalled();

  download.focus();

  await userEvent.keyboard('{Enter}');

  await waitFor(() => {
    expect(click).toHaveBeenCalledTimes(1);
  });

  expect(ctx.openFile.mock.calls).toStrictEqual([['plan']]);
  expect(page.getAllByText('plan.csv')).toHaveLength(1);
});

test('it removes a forgotten file from the agent window before the next read returns', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('plan'), ctx.buildFile('costs')],
    next: null,
  });

  const rendered = ctx.renderRecent();

  const plan = await rendered.findByRole('button', { name: 'Download plan.csv' });

  expect(plan.closest('details')).not.toHaveAttribute('open');
  expect(rendered.getByRole('link', { name: 'All files' })).toHaveAttribute('href', '/files');

  act(() => {
    ctx.pushErases(1, 'plan');
  });

  await waitFor(() => {
    expect(rendered.queryByText('plan.csv')).toBeNull();
  });

  expect(rendered.getByText('costs.csv')).toBeInTheDocument();
});

test('it removes a remotely erased tile and keeps its sibling when the next list fails', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('plan'), ctx.buildFile('costs')],
    next: null,
  });

  const rendered = ctx.renderPage();

  await rendered.findByRole('listitem', { name: 'plan.csv' });

  const before = ctx.countLists();
  const late = ctx.hold('files.list');

  ctx.pushErases(1, 'plan');

  await waitFor(() => {
    ctx.timer.advance(burstQuietMs);

    expect(ctx.countLists()).toBe(before + 1);
  });

  late.reject(new Error('the connection dropped'));

  await rendered.findByRole('alert');

  expect(ctx.listTiles(rendered)).toStrictEqual(['costs.csv']);
});

test('it takes away each file forgotten elsewhere at once, and reads the list once for forgets close together, however slowly their bytes go', async () => {
  const ctx = setupTest();
  const madeWith = { type: 'code.run', id: 'run-2' };

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('plan'), ctx.buildFile('costs'), ctx.buildFile('beds', { madeWith })],
    next: null,
  });

  const rendered = ctx.renderPage();

  await rendered.findByRole('listitem', { name: 'plan.csv' });

  await waitFor(() => {
    expect(rendered.getAllByRole('button', { name: /^Actions for /u })[0]).toBeEnabled();
  });

  const before = ctx.countLists();
  const late = ctx.hold('files.list');

  ctx.updateValue('files.list', { files: [ctx.buildFile('beds', { madeWith })], next: null });
  ctx.pushErases(1, 'plan');
  ctx.pushErases(1, 'costs');

  await waitFor(() => {
    ctx.timer.advance(burstQuietMs);

    expect(ctx.countLists()).toBe(before + 1);
  });

  const meanwhile = ctx.listTiles(rendered);

  for (let count = 0; count < 10; count += 1) {
    ctx.pushRemoval();
    ctx.timer.advance(burstQuietMs);
  }

  late.resolve();

  await waitFor(() => {
    expect(ctx.listTiles(rendered)).toStrictEqual(['beds.csv']);
  });

  expect({ meanwhile, reads: ctx.countLists() - before }).toStrictEqual({
    meanwhile: ['beds.csv'],
    reads: 1,
  });
});

test('it reads the list again when a forget ends while the list is on its way', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('plan'), ctx.buildFile('costs')],
    next: null,
  });

  const rendered = ctx.renderPage();

  const [forget] = await rendered.findAllByRole('button', { name: /^Actions for /u });

  invariant(forget !== undefined, 'each file has a forget button');

  await user.click(forget);

  const item = rendered.getByRole('menuitem', { name: 'Forget' });

  await waitFor(() => {
    expect(item).toBeEnabled();
  });

  await user.click(item);

  expect(rendered.getByRole('dialog', { name: 'Forget this file?' })).toHaveTextContent(
    'Other records and past conversations stay.',
  );

  const before = ctx.countLists();
  const late = ctx.hold('files.list');
  const answer = ctx.hold('kernel.forget');

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(ctx.calls.some((call) => call.operation === 'kernel.forget')).toBeTrue();
  });

  // The erases reach the page before the answer to the forget, so the read after them is on its way
  // when the forget ends.
  ctx.pushErases(3);

  await waitFor(() => {
    ctx.timer.advance(burstQuietMs);

    expect(ctx.countLists()).toBe(before + 1);
  });

  ctx.release('files.list');
  ctx.updateValue('files.list', { files: [ctx.buildFile('seeds')], next: null });
  answer.resolve();

  await waitFor(() => {
    expect(ctx.listTiles(rendered)).toStrictEqual(['seeds.csv']);
  });

  late.resolve();
});

test('it keeps a forgotten file away when the list cannot be read again', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const madeWith = { type: 'code.run', id: 'run-2' };

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('plan'), ctx.buildFile('beds', { madeWith })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const [forget] = await rendered.findAllByRole('button', { name: /^Actions for /u });

  invariant(forget !== undefined, 'each file has a forget button');

  await user.click(forget);

  const item = rendered.getByRole('menuitem', { name: 'Forget' });

  await waitFor(() => {
    expect(item).toBeEnabled();
  });

  await user.click(item);

  expect(rendered.getByRole('dialog', { name: 'Forget this file?' })).toHaveTextContent(
    'Other records and past conversations stay.',
  );

  ctx.updateResult('files.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(ctx.listTiles(rendered)).toStrictEqual(['beds.csv']);
  });

  ctx.pushErases(3);

  await waitFor(() => {
    ctx.timer.advance(burstQuietMs);

    expect(rendered.queryByText('The files did not load.', { exact: false })).not.toBeNull();
  });

  expect(ctx.listTiles(rendered)).toStrictEqual(['beds.csv']);
});

test('it takes only the forgotten file away', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const madeWith = { type: 'garden.order', id: 'order-1' };

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('plan', { madeWith }), ctx.buildFile('costs', { madeWith })],
    next: null,
  });

  ctx.updateValue('kernel.forget', {
    erasedEvents: 1,
  });

  const rendered = ctx.renderPage(undefined, [filesModule]);

  const [forget] = await rendered.findAllByRole('button', { name: /^Actions for /u });

  invariant(forget !== undefined, 'each file has a forget button');

  await user.click(forget);

  const item = rendered.getByRole('menuitem', { name: 'Forget' });

  await waitFor(() => {
    expect(item).toBeEnabled();
  });

  await user.click(item);

  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  await user.click(confirm);

  await waitFor(() => {
    expect(ctx.listTiles(rendered)).toStrictEqual(['costs.csv']);
  });

  expect(ctx.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([
    {
      operation: 'kernel.forget',
      input: { subject: { type: 'files.file', id: 'plan' } },
      clientActionID: expect.any(String),
    },
  ]);
});

test('it searches loaded names and types without opening full files', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [
      ctx.buildFile('plan'),
      ctx.buildFile('coast', { name: 'coast.map', mediaType: 'application/json' }),
    ],
    next: null,
  });

  const rendered = ctx.renderPage();

  await rendered.findByRole('listitem', { name: 'plan.csv' });
  await user.type(rendered.getByRole('searchbox', { name: 'Find a file' }), 'JSON');

  expect(ctx.listTiles(rendered)).toStrictEqual(['coast.map']);
  expect(ctx.openFile).not.toHaveBeenCalled();
});

test('it includes older files in an active search when you ask for them', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('seed')], next: 41 });

  const rendered = ctx.renderPage();

  await rendered.findByRole('listitem', { name: 'seed.csv' });
  await user.type(rendered.getByRole('searchbox', { name: 'Find a file' }), 'LAMP');
  await rendered.findByText('No matches in the files loaded so far.');

  ctx.updateValue('files.list', { files: [ctx.buildFile('lamp')], next: null });

  await user.click(rendered.getByRole('button', { name: 'Show older files' }));
  await rendered.findByRole('listitem', { name: 'lamp.csv' });

  expect(ctx.listTiles(rendered)).toStrictEqual(['lamp.csv']);
  expect(ctx.countLists()).toBe(2);
});

test('it sorts the files by size and keeps the download controls with their files', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('tiny', { bytes: 8 }), ctx.buildFile('wide', { bytes: 16 })],
    next: null,
  });

  const rendered = ctx.renderPage();

  await rendered.findByRole('listitem', { name: 'tiny.csv' });
  await user.selectOptions(rendered.getByRole('combobox', { name: 'Sort files' }), 'Largest first');

  expect(ctx.listTiles(rendered)).toStrictEqual(['wide.csv', 'tiny.csv']);

  expect(rendered.getByRole('listitem', { name: 'wide.csv' })).toContainElement(
    rendered.getByRole('button', { name: 'Download wide.csv' }),
  );
});

test('it leaves SVG files as downloads in the images gallery', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('map', { name: 'map.svg', mediaType: 'image/svg+xml' })],
    next: null,
  });

  const rendered = ctx.renderPage('image');

  await rendered.findByRole('button', { name: 'Download map.svg' });

  expect(rendered.queryByRole('img')).toBeNull();
  expect(rendered.queryByRole('button', { name: /full size/u })).toBeNull();
  expect(ctx.openThumbnail).not.toHaveBeenCalled();
});

test('it opens the requested picture only when its file matches again', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const pending = Promise.withResolvers<OpenedFile>();

  ctx.openFile.mockReturnValue(pending.promise);

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const open = await ctx.showPicture(rendered);

  const search = rendered.getByRole('searchbox', { name: 'Find a file' });

  await user.click(open);
  await user.type(search, 'kites');

  await act(async () => {
    pending.resolve({ kind: 'opened', file: new File(['x'], 'bed.png') });

    await pending.promise;
  });

  const hidden = rendered.baseElement.querySelector('dialog[open]');

  await user.clear(search);

  const picture = await rendered.findByRole('dialog', { name: 'bed.png' });

  expect(hidden).toBeNull();
  expect(picture).toBeVisible();
  expect(ctx.openFile).toHaveBeenCalledTimes(1);
});

test('it keeps an image failure when you filter the file out and back in', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [ctx.buildFile('bed', { name: 'bed.png', mediaType: 'image/png' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const open = await ctx.showPicture(rendered);

  const search = rendered.getByRole('searchbox', { name: 'Find a file' });

  await user.click(open);
  await rendered.findByRole('alert');
  await user.type(search, 'kites');
  await user.clear(search);

  expect(rendered.getByRole('alert')).toHaveTextContent('The image did not open.');
  expect(ctx.openFile).toHaveBeenCalledTimes(1);
});

test('it waits to see the end of the unfiltered list after you clear a search', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', { files: [ctx.buildFile('field')], next: 41 });

  const rendered = ctx.renderPage();

  const search = await rendered.findByRole('searchbox', { name: 'Find a file' });

  await user.type(search, 'kites');

  const button = rendered.getByRole('button', { name: 'Show older files' });

  invariant(button.parentElement !== null, 'the end of the list holds the button');

  ctx.view.setIntersecting(button.parentElement, true);
  ctx.updateValue('files.list', { files: [ctx.buildFile('pond')], next: null });

  await user.clear(search);

  expect(ctx.countLists()).toBe(1);
  expect(ctx.listTiles(rendered)).toStrictEqual(['field.csv']);
});

test('it keeps where a file came from when asking again fails, and asks again on a press', async () => {
  const ctx = setupTest();

  const describe = mock<() => Promise<{ label: string; to: string }>>()
    .mockResolvedValueOnce({ label: 'From “Greenhouse”', to: '/threads/garden' })
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValue({ label: 'From “Orchard”', to: '/threads/garden' });

  ctx.updateValue('files.list', { files: [ctx.buildFile('plan')], next: null });

  const page = ctx.renderPage(undefined, [{ name: 'desk', describeFile: describe }]);

  await page.findByText('From “Greenhouse”');

  reconnectBrowser();

  const again = await page.findByRole('button', { name: 'Try again' });

  expect(page.getByText('From “Greenhouse”')).toBeVisible();
  expect(page.getByRole('link', { name: 'View source' })).toBeVisible();

  await userEvent.setup().click(again);

  await expect(page.findByText('From “Orchard”')).resolves.toBeVisible();

  expect(page.queryByRole('button', { name: 'Try again' })).toBeNull();
});

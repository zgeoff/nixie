import { expect, mock, onTestFinished, test } from 'bun:test';
import type { InputOf, OperationName } from '@heynixie/contract';
import { onlineManager } from '@tanstack/react-query';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { registerStubIntersectionObserver } from '../../system/test-utils/register-stub-intersection-observer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { ImageDetails } from './image-details.tsx';
import { imagesModule } from './images-module.tsx';
import type { ImagesSettings, ListedImage, ShownImage } from './types.ts';

function setupTest() {
  const view = registerStubIntersectionObserver();
  const dollars = { '1024x1024': 0.06, '1536x1024': 0.05, '1024x1536': 0.05 };

  const settings: ImagesSettings = {
    defaultProfile: 'first',
    profiles: {
      first: { provider: 'orchard', model: 'orchard-paint', dollars },
      second: { provider: 'meadow', model: 'meadow-paint', dollars },
    },
    providers: [
      { id: 'orchard', name: 'Orchard', isConnected: true },
      { id: 'meadow', name: 'Meadow', isConnected: false },
    ],
  };

  const stub = buildStubNixie({
    'images.list': { images: [], next: null },
    'images.read-settings': settings,
    'images.connect': null,
    'images.disconnect': true,
    'images.change-settings': null,
  });

  const openFile = mock<typeof stub.nixie.client.openFile>(() =>
    Promise.resolve({ kind: 'opened', file: new File(['x'], 'picture.png') }),
  );

  const facts = {
    shortID: 'img_4d2s',
    fromImageID: null,
    origin: 'drawn' as const,
    size: '1024x1024',
    prompt: null,
    isPinned: false,
    madeAtMs: 0,
  };

  return {
    ...stub,
    view,
    openFile,
    settings,
    buildListed: (
      imageID: string,
      name: string | null,
      more: Partial<ListedImage> = {},
    ): ListedImage => ({
      ...facts,
      imageID,
      name,
      fileID: `file-${imageID}`,
      isForgotten: false,
      ...more,
    }),
    buildShown: (
      imageID: string,
      name: string | null,
      more: Partial<ShownImage> = {},
    ): ShownImage => ({
      ...facts,
      imageID,
      name,
      picture: { fileID: `file-${imageID}` },
      ...more,
    }),
    updateForgotten: (imageID: string, fromImageID: string | null) => {
      stub.updateResult('images.read', {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'forgotten', imageID, fromImageID },
        sentence: 'The picture was forgotten.',
      });
    },
    readInputs: (name: OperationName): readonly unknown[] =>
      stub.calls.filter((call) => call.operation === name).map((call) => call.input),
    show: (address: string) => {
      const root = createRootRoute();

      const router = createRouter({
        history: createMemoryHistory({ initialEntries: [address] }),
        routeTree: root.addChildren([...(imagesModule.routes?.(root) ?? [])]),
      });

      const rendered = render(<RouterProvider router={router} />, {
        nixie: { ...stub.nixie, client: { ...stub.nixie.client, openFile } },
        modules: [imagesModule],
      });

      return { ...rendered, router };
    },
  };
}

test('it removes the full picture when its file is erased and keeps the image details', async () => {
  const ctx = setupTest();
  const streams = buildLiveStreams();
  const image = ctx.buildShown('pond', 'Pond', { prompt: 'A heron' });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <ImageDetails image={image} search={{}} />
    </LiveProvider>,
    {
      nixie: {
        ...ctx.nixie,
        client: { ...ctx.nixie.client, openFile: ctx.openFile, follow: streams.clientFollow },
      },
    },
  );

  await rendered.findByRole('img', { name: 'Pond' });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'files.file', id: image.picture.fileID },
    }),
  });

  await rendered.findByRole('button', { name: 'Retry picture' });

  expect(rendered.queryByRole('img')).toBeNull();
  expect(rendered.getByText('A heron')).toBeInTheDocument();
});

test('it browses the loaded images without changing the gallery scope or opening neighbours early', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.list', {
    images: [ctx.buildListed('pond', 'Pond'), ctx.buildListed('lake', 'Lake')],
    next: null,
  });

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  const page = ctx.show('/images?all=true&image=pond');

  await page.findByRole('heading', { name: 'Pond' });

  const next = await page.findByRole('link', { name: 'Next image' });

  expect(ctx.openFile).toHaveBeenCalledTimes(1);
  expect(page.queryByRole('link', { name: 'Previous image' })).toBeNull();

  ctx.updateValue('images.read', ctx.buildShown('lake', 'Lake'));

  await user.click(next);
  await page.findByRole('heading', { name: 'Lake' });

  expect(page.router.state.location.search).toStrictEqual({ all: true, image: 'lake' });
  expect(page.getByRole('link', { name: 'Previous image' })).toBeVisible();
  expect(page.queryByRole('link', { name: 'Next image' })).toBeNull();

  const close = page.getByRole('button', { name: 'Close' });

  close.focus();

  await user.keyboard('{Alt>}{ArrowLeft}{/Alt}');

  expect(page.router.state.location.search).toStrictEqual({ all: true, image: 'lake' });

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  await user.keyboard('{ArrowLeft}');
  await page.findByRole('heading', { name: 'Pond' });

  expect(page.router.state.location.search).toStrictEqual({ all: true, image: 'pond' });

  ctx.updateValue('images.read', ctx.buildShown('lake', 'Lake'));

  await user.keyboard('{ArrowRight}');
  await page.findByRole('heading', { name: 'Lake' });
  await user.click(page.getByRole('button', { name: 'Close' }));

  await waitFor(() => {
    expect(page.getByRole('link', { name: 'Open Lake' })).toHaveFocus();
  });
});

test('it asks for the pinned images alone until you choose All images, which the address keeps', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/images');

  await rendered.findByText(
    'No image is pinned. Ask nixie to pin a favourite, or open All images.',
  );

  await user.click(rendered.getByRole('button', { name: 'All images' }));

  await rendered.findByText(
    'No images yet. Images appear here when the assistant draws or imports one.',
  );

  const all = rendered.router.state.location.href;

  await user.click(rendered.getByRole('button', { name: 'Pinned' }));
  await rendered.findByText(/^No image is pinned/u);

  expect({
    all,
    pinned: rendered.router.state.location.href,
    asked: ctx.readInputs('images.list').slice(0, 2),
  }).toStrictEqual({
    all: '/images?all=true',
    pinned: '/images',
    asked: [
      { isForgotten: false, limit: 30, isPinned: true },
      { isForgotten: false, limit: 30 },
    ],
  });
});

test('it shows each image by its name or else its ID, with how it came and whether it is pinned', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.list', {
    images: [
      ctx.buildListed('pond', 'Pond', { isPinned: true }),
      ctx.buildListed('storm', null, {
        shortID: 'img_7s1m',
        prompt: 'a stormy pond',
        fromImageID: 'pond',
      }),
      ctx.buildListed('fence', 'Fence', { origin: 'photo' }),
      ctx.buildListed('chart', null, { shortID: 'img_9c3t', origin: 'file' }),
    ],
    next: null,
  });

  const rendered = ctx.show('/images?all=true');

  await rendered.findByRole('listitem', { name: 'Pond' });

  const marks = within(rendered.getByRole('list', { name: 'Images' }))
    .getAllByRole('listitem')
    .map((tile) => [tile.getAttribute('aria-label'), tile.lastElementChild?.textContent]);

  expect(marks).toStrictEqual([
    ['Pond', 'Pinned'],
    ['img_7s1m', 'Edit'],
    ['Fence', 'Imported photo'],
    ['img_9c3t', 'Imported file'],
  ]);
});

test('it loads the thumbnail of a tile once you see it, and never the full image', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.list', { images: [ctx.buildListed('pond', 'Pond')], next: null });

  const rendered = ctx.show('/images?all=true');

  const waiting = await rendered.findByText('Loading…');

  const before = ctx.openFile.mock.calls.length;

  ctx.view.setIntersecting(waiting, true);

  await rendered.findByRole('img', { name: 'Pond' });

  expect({ before, calls: ctx.openFile.mock.calls }).toStrictEqual({
    before: 0,
    calls: [['file-pond', { size: 'thumbnail' }]],
  });
});

test('it opens an image in full size with its name, its prompt and what it was edited from', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.list', { images: [ctx.buildListed('pond', 'Pond')], next: null });
  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond', { prompt: 'a heron in a pond' }));

  const rendered = ctx.show('/images?all=true');

  const tile = await rendered.findByRole('link', { name: 'Open Pond' });

  await user.click(tile);

  const dialog = await rendered.findByRole('dialog', { name: 'Image' });

  await within(dialog).findByRole('img', { name: 'Pond' });

  expect(rendered.router.state.location.href).toBe('/images?all=true&image=pond');
  expect(within(dialog).getByRole('heading', { name: 'Pond' })).toBeVisible();
  expect(within(dialog).getByText('a heron in a pond')).toBeVisible();
  expect(ctx.openFile).toHaveBeenLastCalledWith('file-pond');
});

test('it shows the ID of an image with no name, and of the one it was edited from', async () => {
  const ctx = setupTest();

  ctx.updateValueByInput('images.read', (input) =>
    pickField(input, 'imageID') === 'storm'
      ? ctx.buildShown('storm', null, {
          shortID: 'img_7s1m',
          prompt: 'a stormy pond',
          fromImageID: 'pond',
        })
      : ctx.buildShown('pond', null, { prompt: 'a heron in a pond' }),
  );

  const rendered = ctx.show('/images?image=storm');

  await rendered.findByRole('heading', { name: 'img_7s1m' });

  await expect(rendered.findByRole('link', { name: 'img_4d2s' })).resolves.toBeVisible();
});

test('it opens an image from a link that holds the ID the assistant uses, and keeps its whole ID', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  const rendered = ctx.show('/images?all=true&image=img_4d2s');

  await rendered.findByRole('heading', { name: 'Pond' });

  expect(rendered.router.state.location.href).toBe('/images?all=true&image=pond');
  expect(rendered.router.history.length).toBe(1);
});

test('it closes an image on a press, and keeps the list as it was', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  const rendered = ctx.show('/images?all=true&image=pond');

  const close = await rendered.findByRole('button', { name: 'Close' });

  await user.click(close);

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  expect(rendered.router.state.location.href).toBe('/images?all=true');
});

test('it follows the chain of edits back through the link', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.read', ctx.buildShown('storm', 'Storm', { fromImageID: 'pond' }));

  const rendered = ctx.show('/images?image=storm');

  const link = await rendered.findByRole('link', { name: 'Storm' });

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  await user.click(link);

  await waitFor(() => {
    expect(rendered.router.state.location.href).toBe('/images?image=pond');
  });
});

test.each([
  ['file', 'Imported from a file'],
  ['photo', 'Imported from a photo'],
] as const)('it says of an image that came from a %s: %s', async (origin, line) => {
  const ctx = setupTest();

  ctx.updateValue('images.read', ctx.buildShown('fence', 'Fence', { origin }));

  const rendered = ctx.show('/images?image=fence');

  await rendered.findByText(line);

  expect(rendered.queryByText(/^Edited from/u)).toBeNull();
});

test('it says Forgotten of a forgotten image, keeps its link back, and offers no forget', async () => {
  const ctx = setupTest();

  ctx.updateForgotten('storm', 'pond');

  const rendered = ctx.show('/images?image=storm');

  await rendered.findByRole('heading', { name: 'Forgotten' });
  await rendered.findByRole('link', { name: 'Forgotten' });

  expect(rendered.queryByRole('button', { name: 'Image actions' })).toBeNull();
  expect(ctx.openFile).not.toHaveBeenCalled();
});

test('it forgets an image on a second press, and then shows it as forgotten', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.list', { images: [ctx.buildListed('pond', 'Pond')], next: null });
  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));
  ctx.updateValue('images.forget', { imageID: 'pond' });

  const rendered = ctx.show('/images?all=true&image=pond');

  const forget = await rendered.findByRole('button', { name: 'Image actions' });

  await user.click(forget);
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  const question = rendered.getByRole('group', { name: 'Forget this picture' });
  const confirm = within(question).getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  const before = ctx.readInputs('images.forget').length;

  ctx.updateValue('images.list', { images: [], next: null });
  ctx.updateForgotten('pond', null);

  await user.click(confirm);
  await rendered.findByRole('heading', { name: 'Forgotten' });

  expect(rendered.queryByRole('heading', { name: 'Pond' })).toBeNull();

  await waitFor(() => {
    expect(rendered.queryByRole('listitem', { name: 'Pond' })).toBeNull();
  });

  expect(question).toHaveTextContent(
    'Forget this picture for good? nixie erases the picture, its prompt and its name. If nixie sent it in the conversation, the message stays without the picture. A photo or file you sent stays.',
  );

  expect({ before, after: ctx.readInputs('images.forget') }).toStrictEqual({
    before: 0,
    after: [{ imageID: 'pond' }],
  });
});

test('it shows nothing it read before of an image that you open again, until it has read it again', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.list', { images: [ctx.buildListed('pond', null)], next: null });
  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  const rendered = ctx.show('/images?all=true&image=pond');

  await rendered.findByRole('heading', { name: 'Pond' });
  await user.click(rendered.getByRole('button', { name: 'Close' }));

  const tile = await rendered.findByRole('link', { name: 'Open img_4d2s' });

  const gate = ctx.hold('images.read');

  await user.click(tile);
  await rendered.findByText('Loading the image…');

  expect(rendered.queryByRole('heading', { name: 'Pond' })).toBeNull();

  gate.resolve();
});

test('it takes a forgotten image and its tile off the page before it has read either again', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.list', {
    images: [ctx.buildListed('storm', 'Storm'), ctx.buildListed('pond', 'Pond')],
    next: null,
  });

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));
  ctx.updateValue('images.forget', { imageID: 'pond' });

  const rendered = ctx.show('/images?all=true&image=pond');

  const forget = await rendered.findByRole('button', { name: 'Image actions' });

  await user.click(forget);
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  const confirm = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  const reads = [ctx.hold('images.read'), ctx.hold('images.list')];

  await user.click(confirm);
  await rendered.findByText('Loading the image…');

  const tiles = rendered.getAllByRole('listitem').map((tile) => tile.getAttribute('aria-label'));

  expect(rendered.queryByRole('heading', { name: 'Pond' })).toBeNull();
  expect(tiles).toStrictEqual(['Storm']);

  for (const read of reads) {
    read.resolve();
  }
});

test('it takes the tile of a forgotten image off the list that you go back to', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.list', {
    images: [ctx.buildListed('storm', 'Storm'), ctx.buildListed('pond', 'Pond')],
    next: null,
  });

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));
  ctx.updateValue('images.forget', { imageID: 'pond' });

  const rendered = ctx.show('/images');

  await rendered.findByRole('listitem', { name: 'Pond' });
  await user.click(rendered.getByRole('button', { name: 'All images' }));

  const tile = await rendered.findByRole('link', { name: 'Open Pond' });

  await user.click(tile);

  const forget = await rendered.findByRole('button', { name: 'Image actions' });

  await user.click(forget);
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  const confirm = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  const reads = [ctx.hold('images.read'), ctx.hold('images.list')];

  await user.click(confirm);
  await rendered.findByText('Loading the image…');
  await user.click(rendered.getByRole('button', { name: 'Close' }));
  await user.click(rendered.getByRole('button', { name: 'Pinned' }));

  await waitFor(() => {
    expect(rendered.router.state.location.href).toBe('/images');
  });

  await rendered.findByRole('listitem', { name: 'Storm' });

  expect(rendered.queryByRole('listitem', { name: 'Pond' })).toBeNull();

  for (const read of reads) {
    read.resolve();
  }
});

test('it shows nothing it read before of an image when a later read of it fails', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.read', ctx.buildShown('storm', 'Storm', { fromImageID: 'pond' }));

  const rendered = ctx.show('/images?image=storm');

  await rendered.findByRole('heading', { name: 'Storm' });

  ctx.updateResult('images.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  // A browser that comes back online reads the open image again.
  onlineManager.setOnline(false);
  onlineManager.setOnline(true);

  await rendered.findByText(/^The image did not load\./u);

  expect(rendered.queryByRole('heading', { name: 'Storm' })).toBeNull();
  expect(rendered.queryByText(/^Edited from/u)).toBeNull();
});

test('it keeps the image when you press Keep', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  const rendered = ctx.show('/images?image=pond');

  const forget = await rendered.findByRole('button', { name: 'Image actions' });

  await user.click(forget);
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  await user.click(rendered.getByRole('button', { name: 'Keep' }));

  expect(rendered.getByRole('button', { name: 'Image actions' })).toBeVisible();
  expect(ctx.readInputs('images.forget')).toStrictEqual([]);
});

test('it opens an image again on a press after it did not open', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.openFile.mockRejectedValueOnce(new Error('the network dropped'));
  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  const rendered = ctx.show('/images?image=pond');

  const again = await rendered.findByRole('button', { name: 'Retry picture' });

  await user.click(again);

  await expect(rendered.findByRole('img', { name: 'Pond' })).resolves.toBeVisible();
});

test('it says that an image did not load when nixie has none under that ID', async () => {
  const ctx = setupTest();

  ctx.updateResult('images.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-image', imageID: 'pond' },
    sentence: 'No picture in the library has that ID.',
  });

  const rendered = ctx.show('/images?image=pond');

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The image did not load. No picture in the library has that ID.');
  expect(rendered.queryByRole('button', { name: 'Retry image' })).toBeNull();
});

test('it loads the older images after the last one on a press', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.list', { images: [ctx.buildListed('pond', 'Pond')], next: 'pond' });

  const rendered = ctx.show('/images?all=true');

  const older = await rendered.findByRole('button', { name: 'Show older images' });

  ctx.updateValue('images.list', { images: [ctx.buildListed('fence', 'Fence')], next: null });

  await user.click(older);
  await rendered.findByRole('listitem', { name: 'Fence' });

  expect(rendered.getByRole('listitem', { name: 'Pond' })).toBeInTheDocument();

  expect(ctx.readInputs('images.list')).toStrictEqual([
    { isForgotten: false, limit: 30 },
    { isForgotten: false, limit: 30, after: 'pond' },
  ]);
});

test('it says nothing of no images while older ones are left to load', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.list', { images: [], next: 'pond' });

  const rendered = ctx.show('/images');

  await rendered.findByRole('button', { name: 'Show older images' });

  expect(rendered.queryByText(/^No image is pinned/u)).toBeNull();
});

test('it loads the list again on a press after it did not load', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateResult('images.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const rendered = ctx.show('/images?all=true');

  const again = await rendered.findByRole('button', { name: 'Retry gallery' });

  ctx.updateValue('images.list', { images: [ctx.buildListed('pond', 'Pond')], next: null });

  await user.click(again);

  await expect(rendered.findByRole('listitem', { name: 'Pond' })).resolves.toBeVisible();
});

test('it skips connection instructions when no provider is installed', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.read-settings', { ...ctx.settings, providers: [] });

  const rendered = ctx.show('/images');

  await rendered.findByText('No drawing providers are installed.');

  expect(rendered.queryByText(/Connect a provider/u)).toBeNull();
});

test('it explains how to start drawing without putting key forms in the gallery', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.read-settings', {
    ...ctx.settings,
    providers: ctx.settings.providers.map((provider) => ({ ...provider, isConnected: false })),
  });

  const rendered = ctx.show('/images');

  await rendered.findByText('Connect a provider in Drawing settings to draw new images.');

  expect(rendered.queryByRole('form', { name: 'Orchard' })).toBeNull();

  const user = userEvent.setup();

  await user.click(rendered.getByRole('link', { name: 'Drawing settings' }));
  await rendered.findByRole('form', { name: 'Orchard' });

  expect(
    rendered.getByText(
      'The assistant can draw once you connect a provider with its API key. Each picture costs money there.',
    ),
  ).toBeVisible();
});

test('it leaves the settings open after the first key, for a second one', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('images.read-settings', {
    ...ctx.settings,
    providers: ctx.settings.providers.map((provider) => ({ ...provider, isConnected: false })),
  });

  const rendered = ctx.show('/drawing-settings');

  const form = await rendered.findByRole('form', { name: 'Orchard' });

  ctx.updateValue('images.read-settings', ctx.settings);

  await user.type(within(form).getByLabelText('API key'), 'pear-pear-pear-pear');
  await user.click(within(form).getByRole('button', { name: 'Save' }));

  const connected = await rendered.findByText('Orchard: connected');

  expect(connected).toBeVisible();
  expect(rendered.getByRole('form', { name: 'Meadow' })).toBeVisible();
});

test('it opens the connected providers from the gallery and returns to the images', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/images');

  const settings = await rendered.findByRole('link', { name: 'Drawing settings' });

  expect(rendered.queryByRole('form', { name: 'Orchard' })).toBeNull();

  await user.click(settings);
  await rendered.findByRole('form', { name: 'Orchard' });

  expect(rendered.router.state.location.pathname).toBe('/drawing-settings');
  expect(rendered.queryByRole('button', { name: 'All images' })).toBeNull();

  await user.click(rendered.getByRole('link', { name: 'Images' }));
  await rendered.findByRole('button', { name: 'Pinned' });

  expect(rendered.router.state.location.pathname).toBe('/images');
});

test('it sends a pasted key without the space around it, and then drops it from the page', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const form = within(rendered.getByRole('form', { name: 'Meadow' }));
  const field = form.getByLabelText('API key');

  await user.type(field, ' pear-pear-pear-pear ');
  await user.click(form.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(field).toHaveValue('');
  });

  const expected: InputOf<'images.connect'> = { provider: 'meadow', key: 'pear-pear-pear-pear' };

  expect(ctx.readInputs('images.connect')).toStrictEqual([expected]);
});

test('it disconnects a provider, and says to end its key there too', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const form = within(rendered.getByRole('form', { name: 'Orchard' }));

  ctx.updateValue('images.read-settings', {
    ...ctx.settings,
    providers: ctx.settings.providers.map((provider) => ({ ...provider, isConnected: false })),
  });

  await user.click(form.getByRole('button', { name: 'Disconnect' }));

  const said = await rendered.findByText(
    'nixie no longer has the key. It still works at Orchard, so end it there too.',
  );

  expect(said).toBeVisible();
  expect(ctx.readInputs('images.disconnect')).toStrictEqual([{ provider: 'orchard' }]);
});

test('it says so when nixie does not take a key', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateResult('images.connect', {
    kind: 'invalid',
    issues: [{ path: ['key'], message: 'paste the whole key' }],
  });

  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const form = within(rendered.getByRole('form', { name: 'Meadow' }));

  await user.type(form.getByLabelText('API key'), 'pear');
  await user.click(form.getByRole('button', { name: 'Save' }));

  const alert = await form.findByRole('alert');

  expect(alert).toHaveTextContent('The key was not saved.');
  expect(form.getByLabelText('API key')).toHaveValue('pear');
});

test('it saves a changed profile with the others as they were, and sends no price', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const form = within(rendered.getByRole('form', { name: 'Profile second' }));

  await user.selectOptions(form.getByLabelText('Provider'), 'Orchard');
  await user.clear(form.getByLabelText('Model'));
  await user.type(form.getByLabelText('Model'), 'orchard-ink');

  expect(form.queryByLabelText(/dollars/u)).toBeNull();

  await user.click(form.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readInputs('images.change-settings')).toStrictEqual([
      {
        profiles: {
          first: { provider: 'orchard', model: 'orchard-paint' },
          second: {
            provider: 'orchard',
            model: 'orchard-ink',
          },
        },
      },
    ]);
  });
});

test('it refuses an empty model identifier', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const form = within(rendered.getByRole('form', { name: 'Profile first' }));

  await user.clear(form.getByLabelText('Model'));
  await user.click(form.getByRole('button', { name: 'Save' }));

  expect(form.getByRole('alert')).toHaveTextContent('Enter a model identifier and a profile name.');
  expect(ctx.readInputs('images.change-settings')).toStrictEqual([]);
});

test('it shows a saved estimate, and neither asks you for a price nor sends one', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const form = within(rendered.getByRole('form', { name: 'Profile first' }));

  expect(form.getByText(/Orchard · \$0.05–\$0.06/u)).toBeVisible();
  expect(form.queryByLabelText(/dollars/u)).toBeNull();

  await user.click(form.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readInputs('images.change-settings')).toStrictEqual([
      {
        profiles: {
          first: { provider: 'orchard', model: 'orchard-paint' },
          second: { provider: 'meadow', model: 'meadow-paint' },
        },
      },
    ]);
  });
});

test('it makes another profile the default on a press', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const form = within(rendered.getByRole('form', { name: 'Profile second' }));

  ctx.updateValue('images.read-settings', { ...ctx.settings, defaultProfile: 'second' });

  await user.click(form.getByRole('button', { name: 'Make it the default' }));
  await rendered.findByText('second, the default');

  expect(ctx.readInputs('images.change-settings')).toStrictEqual([{ defaultProfile: 'second' }]);
});

test('it loads one image again on a press after it did not load', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateResult('images.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const rendered = ctx.show('/images?image=pond');

  const again = await rendered.findByRole('button', { name: 'Retry image' });

  expect(rendered.getByRole('alert')).not.toContainElement(again);

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  await user.click(again);

  await expect(rendered.findByRole('heading', { name: 'Pond' })).resolves.toBeVisible();
});

test('it keeps what you typed when the settings fail to load again, and loads them on a press', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const field = within(rendered.getByRole('form', { name: 'Meadow' })).getByLabelText('API key');

  await user.type(field, 'pear');

  ctx.updateResult('images.read-settings', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const other = within(rendered.getByRole('form', { name: 'Profile second' }));

  await user.click(other.getByRole('button', { name: 'Make it the default' }));

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  // The forms can hold an old setting, so none of them saves until the settings load.
  expect(other.getByRole('button', { name: 'Save' })).toBeDisabled();

  ctx.updateValue('images.read-settings', ctx.settings);

  await user.click(again);

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Load them again' })).toBeNull();
  });

  expect(field).toHaveValue('pear');
});

test('it holds every Save while one change of the settings is under way', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const first = within(rendered.getByRole('form', { name: 'Profile first' }));
  const second = within(rendered.getByRole('form', { name: 'Profile second' }));
  const answer = ctx.hold('images.change-settings');

  await user.click(second.getByRole('button', { name: 'Make it the default' }));

  expect(first.getByRole('button', { name: 'Save' })).toBeDisabled();

  answer.resolve();

  await waitFor(() => {
    expect(first.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});

test('it saves no setting while the read after a change waits or is under way', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const first = within(rendered.getByRole('form', { name: 'Profile first' }));
  const second = within(rendered.getByRole('form', { name: 'Profile second' }));

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  // The change reaches nixie, and the browser then holds the read back.
  onlineManager.setOnline(false);

  await user.click(second.getByRole('button', { name: 'Make it the default' }));

  await waitFor(() => {
    expect(ctx.readInputs('images.change-settings')).toHaveLength(1);
  });

  const whileOffline = first.getByRole('button', { name: 'Save' }).matches(':disabled');
  const reading = ctx.hold('images.read-settings');

  onlineManager.setOnline(true);

  await waitFor(() => {
    expect(ctx.readInputs('images.read-settings')).toHaveLength(2);
  });

  const whileReading = first.getByRole('button', { name: 'Save' }).matches(':disabled');

  reading.resolve();

  await waitFor(() => {
    expect(first.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  expect({ whileOffline, whileReading }).toStrictEqual({ whileOffline: true, whileReading: true });
});

test('it filters the catalogue and adds the chosen model without copying prices into the saved profiles', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const dollars = { '1024x1024': 0.02, '1536x1024': 0.03, '1024x1536': 0.04 };

  const ink = {
    model: 'ink',
    name: 'Ink',
    description: 'Line drawings',
    generate: true,
    edit: false,
    maxReferences: 0,
    dollars,
  };

  ctx.updateValue('images.read-settings', {
    ...ctx.settings,
    providers: [
      {
        id: 'orchard',
        name: 'Orchard',
        isConnected: true,
        models: [
          ink,
          { ...ink, model: 'wash', name: 'Wash', description: 'Watercolour', edit: true },
        ],
      },
      { id: 'meadow', name: 'Meadow', isConnected: false },
    ],
  });

  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });
  await user.click(rendered.getByRole('button', { name: 'Add model' }));
  await user.selectOptions(rendered.getByLabelText('Filter by capability'), 'Edit');

  expect(rendered.queryByText('Ink')).toBeNull();

  await user.type(rendered.getByLabelText('Search models'), 'graphite');

  expect(rendered.getByText('No matching models.')).toBeVisible();

  await user.clear(rendered.getByLabelText('Search models'));
  await user.click(rendered.getByRole('button', { name: 'Add' }));

  await waitFor(() => {
    expect(ctx.readInputs('images.change-settings')).toStrictEqual([
      {
        profiles: {
          first: { provider: 'orchard', model: 'orchard-paint' },
          second: { provider: 'meadow', model: 'meadow-paint' },
          'orchard-wash': { provider: 'orchard', model: 'wash' },
        },
      },
    ]);
  });
});

test('it removes only the confirmed profile and keeps the default', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });

  const form = within(rendered.getByRole('form', { name: 'Profile second' }));

  await user.click(form.getByText('Edit settings'));
  await user.click(form.getByRole('button', { name: 'Remove' }));
  await user.click(form.getByRole('button', { name: 'Cancel' }));

  expect(ctx.readInputs('images.change-settings')).toStrictEqual([]);

  await user.click(form.getByRole('button', { name: 'Remove' }));
  await user.click(form.getByRole('button', { name: 'Confirm removal' }));

  await waitFor(() => {
    expect(ctx.readInputs('images.change-settings')).toStrictEqual([
      { profiles: { first: { provider: 'orchard', model: 'orchard-paint' } } },
    ]);
  });
});

test('it refuses a duplicate manual name and adds a new profile with unknown prices', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = ctx.show('/drawing-settings');

  await rendered.findByRole('form', { name: 'Orchard' });
  await user.click(rendered.getByRole('button', { name: 'Add model' }));
  await user.click(rendered.getByRole('button', { name: 'Add a model manually' }));

  const form = within(rendered.getByRole('form', { name: 'Profile' }));

  await user.type(form.getByLabelText('Profile name'), 'first');
  await user.type(form.getByLabelText('Model'), 'graphite');
  await user.selectOptions(form.getByLabelText('Picture inputs'), 'Edit only, up to 2 references');
  await user.click(form.getByRole('button', { name: 'Save' }));

  expect(ctx.readInputs('images.change-settings')).toStrictEqual([]);

  await user.clear(form.getByLabelText('Profile name'));
  await user.type(form.getByLabelText('Profile name'), 'third');
  await user.click(form.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readInputs('images.change-settings')).toStrictEqual([
      {
        profiles: {
          first: { provider: 'orchard', model: 'orchard-paint' },
          second: { provider: 'meadow', model: 'meadow-paint' },
          third: {
            provider: 'orchard',
            model: 'graphite',
            editReferences: 2,
          },
        },
      },
    ]);
  });
});

test('it lets you retry when the browser cannot display the full picture', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.read', ctx.buildShown('moon', 'Moon'));

  const rendered = ctx.show('/images?image=moon');

  const picture = await rendered.findByRole('img', { name: 'Moon' });

  // The browser reports a decode failure without a user action.
  fireEvent.error(picture);

  expect(rendered.getByRole('button', { name: 'Retry picture' })).toBeEnabled();
});

test('it takes you to the first picture of a loaded month', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.list', {
    images: [
      ctx.buildListed('garden', 'Garden', { madeAtMs: new Date(2031, 7, 6).getTime() }),
      ctx.buildListed('lake', 'Lake', { madeAtMs: new Date(2031, 6, 5).getTime() }),
    ],
    next: null,
  });

  const rendered = ctx.show('/images?all=true');

  const jump = await rendered.findByRole('combobox', { name: 'Jump to month' });

  await user.selectOptions(
    jump,
    new Date(2031, 6, 5).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
  );

  expect(rendered.getByRole('link', { name: 'Open Lake' })).toHaveFocus();
});

test('it follows an edit from the original without changing the gallery filter', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValueByInput('images.list', (input) => ({
    images:
      pickField(input, 'fromImageID') === 'lake'
        ? [ctx.buildListed('dusk', 'Dusk', { fromImageID: 'lake' })]
        : [],
    next: null,
  }));

  ctx.updateValueByInput('images.read', (input) =>
    pickField(input, 'imageID') === 'lake'
      ? ctx.buildShown('lake', 'Lake')
      : ctx.buildShown('dusk', 'Dusk', { fromImageID: 'lake' }),
  );

  const rendered = ctx.show('/images?all=true&image=lake');

  const edits = await rendered.findByRole('button', { name: 'Show edits' });

  await user.click(edits);

  const link = await rendered.findByRole('link', { name: 'Dusk' });

  await user.click(link);
  await rendered.findByRole('heading', { name: 'Dusk' });

  expect(rendered.router.state.location.href).toBe('/images?all=true&image=dusk');
});

test('it clears the old scroll offset when you follow an edit back to its original', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValueByInput('images.read', (input) =>
    pickField(input, 'imageID') === 'lake'
      ? ctx.buildShown('lake', 'Lake')
      : ctx.buildShown('dusk', 'Dusk', { fromImageID: 'lake' }),
  );

  const rendered = ctx.show('/images?image=dusk');

  const link = await rendered.findByRole('link', { name: 'Lake' });

  const dialog = rendered.getByRole('dialog', { name: 'Image' });

  dialog.scrollTop = 540;

  await user.click(link);
  await rendered.findByRole('heading', { name: 'Lake' });

  expect(dialog.scrollTop).toBe(0);
});

test('it explains a settings failure without hiding saved images', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.list', { images: [ctx.buildListed('pool', 'Pool')], next: null });
  ctx.updateResult('images.read-settings', { kind: 'stopped', hasBegun: false });

  const rendered = ctx.show('/images');

  const retry = await rendered.findByRole('button', { name: 'Retry settings' });

  ctx.updateValue('images.read-settings', ctx.settings);

  await user.click(retry);

  await waitFor(() => {
    expect({
      retry: rendered.queryByRole('button', { name: 'Retry settings' }),
      name: rendered.getByRole('link', { name: 'Open Pool' }).getAttribute('aria-label'),
    }).toStrictEqual({ retry: null, name: 'Open Pool' });
  });
});

test('it focuses the gallery heading after closing an image opened from a direct link', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  const rendered = ctx.show('/images?image=pond');

  const button = await rendered.findByRole('button', { name: 'Close' });

  await user.click(button);

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  expect(rendered.getByRole('heading', { name: 'Images' })).toHaveFocus();
});

test('it keeps forgotten edit names out of view while reopening the list', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read', ctx.buildShown('pond', 'Pond'));

  ctx.updateValueByInput('images.list', (input) => ({
    images:
      pickField(input, 'fromImageID') === 'pond'
        ? [ctx.buildListed('swan', 'Swan', { fromImageID: 'pond' })]
        : [],
    next: null,
  }));

  const rendered = ctx.show('/images?image=pond');

  const button = await rendered.findByRole('button', { name: 'Show edits' });

  await user.click(button);
  await rendered.findByRole('link', { name: 'Swan' });
  await user.click(rendered.getByRole('button', { name: 'Hide edits' }));

  ctx.updateValue('images.list', { images: [], next: null });

  const gate = ctx.hold('images.list');

  await user.click(rendered.getByRole('button', { name: 'Show edits' }));

  const stale = rendered.queryByRole('link', { name: 'Swan' });

  gate.resolve();

  await rendered.findByText('No saved edits of this image.');

  expect(stale).toBeNull();
});

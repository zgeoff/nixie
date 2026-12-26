import { expect, jest, onTestFinished, spyOn, test } from 'bun:test';
import { SCREEN_FILES_PATH } from '@heynixie/screen-page';
import type { Scene } from '@heynixie/screen-page';
import { act, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import invariant from 'tiny-invariant';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { DrawnScreen } from './drawn-screen.tsx';
import {
  buildMockScene,
  buildMockScenePage,
  buildMockSceneRegion,
} from './test-utils/build-mock-scene.ts';
import { buildStubScreenFeed } from './test-utils/build-stub-screen-feed.ts';

interface ShownProps {
  readonly first: Scene;

  // gets what changes the scene
  readonly onMount: (update: (scene: Scene) => void) => void;
}

function setupTest() {
  // The test's DOM loads no frame, so each frame gets a window that keeps what is posted to it.
  const windows = new WeakMap<
    HTMLIFrameElement,
    { readonly heard: unknown[]; readonly target: MessagePort }
  >();

  const pickWindow = (frame: HTMLIFrameElement) => {
    const held = windows.get(frame);

    if (held !== undefined) {
      return held;
    }

    const heard: unknown[] = [];

    const target = new MessageChannel().port1;

    spyOn(target, 'postMessage').mockImplementation((data: unknown) => {
      heard.push(data);
    });

    const made = { heard, target };

    windows.set(frame, made);

    return made;
  };

  const original = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');

  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get(this: HTMLIFrameElement) {
      return pickWindow(this).target;
    },
  });

  onTestFinished(() => {
    if (original !== undefined) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', original);
    }
  });

  const stub = buildStubNixie({ 'screens.tap': { hasWoken: false } });

  const screen = buildStubScreenFeed(
    { connection: 'open', scene: null },
    {
      kind: 'whole',
      status: 200,
      type: 'text/plain',
      body: 'high',
      fetchedAt: '2030-01-01T00:00:00.000Z',
    },
  );

  const touches = { count: 0 };

  // Shows whatever scene it was last given.
  const Shown = (props: ShownProps) => {
    const [scene, setScene] = useState(props.first);
    const onMount = props.onMount;

    useEffect(() => {
      onMount(setScene);
    }, [onMount]);

    return (
      <DrawnScreen
        feed={screen.feed}
        onTouch={() => {
          touches.count += 1;
        }}
        scene={scene}
      />
    );
  };

  return {
    ...screen,
    stub,
    touches,

    // Shows the scene, and gives what tells the frame of a region from the page around it.
    show: (scene: Scene) => {
      const held: { update: (next: Scene) => void } = { update: () => {} };

      const keepUpdate = (update: (next: Scene) => void): void => {
        held.update = update;
      };

      const rendered = render(<Shown first={scene} onMount={keepUpdate} />, {
        nixie: stub.nixie,
      });

      const getFrame = (region = 'main') => {
        const frame = rendered.container.querySelector<HTMLIFrameElement>(
          `[data-region="${region}"] iframe`,
        );

        invariant(frame, 'the region holds a frame');

        return frame;
      };

      return {
        rendered,
        getFrame,
        update: (next: Scene) => {
          act(() => {
            held.update(next);
          });
        },

        // Posts what the script around a page posts, from the window of its frame.
        post: (message: Readonly<Record<string, unknown>>, region?: string) => {
          act(() => {
            globalThis.dispatchEvent(
              new MessageEvent('message', {
                source: getFrame(region).contentWindow,
                data: { nixie: true, ...message },
              }),
            );
          });
        },

        // Everything posted into the frame so far.
        listHeard: (region?: string) => pickWindow(getFrame(region)).heard,
      };
    },
    layout: (...regions: readonly Parameters<typeof buildMockSceneRegion>[0][]) =>
      buildMockScene({
        layout: {
          columns: ['2fr', '1fr'],
          rows: ['1fr'],
          regions: regions.map((region) => buildMockSceneRegion(region)),
        },
      }),
  };
}

test('it puts each region in its columns and rows, and draws nothing in a blank one', () => {
  const ctx = setupTest();

  const shown = ctx.show(
    ctx.layout(
      { region: 'left', page: buildMockScenePage(), background: 'navy' },
      { region: 'right', column: 2, rowSpan: 1 },
    ),
  );

  const grid = shown.rendered.container.querySelector<HTMLElement>('[data-screen="layout"]');
  const cells = [...shown.rendered.container.querySelectorAll<HTMLElement>('[data-region]')];

  expect({
    columns: grid?.style.gridTemplateColumns,
    cells: cells.map((cell) => [
      cell.style.gridColumn,
      cell.style.backgroundColor,
      cell.childElementCount,
    ]),
  }).toStrictEqual({
    columns: 'minmax(0, 2fr) minmax(0, 1fr)',
    cells: [
      ['1 / span 1', 'navy', 1],
      ['2 / span 1', '', 0],
    ],
  });
});

test('it frames a page in a sandbox that grants scripts and nothing else', () => {
  const ctx = setupTest();
  const frame = ctx.show(ctx.layout({ page: buildMockScenePage() })).getFrame();

  expect({
    sandbox: frame.getAttribute('sandbox'),
    referrer: frame.getAttribute('referrerpolicy'),
    source: frame.getAttribute('src'),
    allow: frame.getAttribute('allow'),
  }).toStrictEqual({
    sandbox: 'allow-scripts',
    referrer: 'no-referrer',
    source: '/rpc/pages/screens/ticket-tides/index.html',
    allow: null,
  });
});

test('it keeps the frame while the inputs change, and loads a new one for another page', () => {
  const ctx = setupTest();
  const page = buildMockScenePage();
  const shown = ctx.show(ctx.layout({ page }));
  const first = shown.getFrame();

  shown.update(ctx.layout({ page: { ...page, inputs: { port: 'South' }, inputKey: 'key-2' } }));

  const second = shown.getFrame();

  shown.update(ctx.layout({ page: { ...page, path: 'ticket-2/index.html', revision: 2 } }));

  expect([second === first, shown.getFrame() === first]).toStrictEqual([true, false]);
});

test('it keeps the pages of a layout loaded while a show covers it', () => {
  const ctx = setupTest();
  const scene = ctx.layout({ page: buildMockScenePage() });
  const shown = ctx.show(scene);
  const first = shown.getFrame();

  shown.update({
    ...scene,
    show: { shownID: 'shown-2', block: { kind: 'markdown', text: '# Fire drill' } },
  });

  expect({
    isSame: shown.getFrame() === first,
    heading: shown.rendered.getByRole('heading').textContent,
  }).toStrictEqual({ isSame: true, heading: 'Fire drill' });
});

test('it draws the words and the pictures of the idle scene in their order', () => {
  const ctx = setupTest();

  const shown = ctx.show(
    buildMockScene({
      idle: [
        { kind: 'markdown', text: '# Saturday' },
        { kind: 'picture', path: 'ticket-moss', fit: 'whole' },
        { kind: 'markdown', text: '## Low tide at six' },
      ],
    }),
  );

  const parts = [...shown.rendered.container.querySelectorAll('h1, h2, h3, img')];

  expect(parts.map((part) => part.getAttribute('src') ?? part.textContent)).toStrictEqual([
    'Saturday',
    `${SCREEN_FILES_PATH}ticket-moss`,
    'Low tide at six',
  ]);
});

test('it gives a page its inputs once it is ready, and again when they change', async () => {
  const ctx = setupTest();
  const page = buildMockScenePage();
  const shown = ctx.show(ctx.layout({ page }));

  shown.post({ type: 'ready' });
  shown.update(ctx.layout({ page: { ...page, inputs: { port: 'South' }, inputKey: 'key-2' } }));

  await waitFor(() => {
    expect(shown.listHeard()).toStrictEqual([
      { nixie: true, type: 'inputs', data: { port: 'North' }, inputKey: 'key-1' },
      { nixie: true, type: 'inputs', data: { port: 'South' }, inputKey: 'key-2' },
    ]);
  });
});

test('it holds a message until the page is ready, and gives it to that page alone', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    ctx.layout(
      { region: 'left', page: buildMockScenePage() },
      { region: 'right', page: buildMockScenePage({ shownID: 'shown-moss' }) },
    ),
  );

  ctx.notify({ kind: 'message', shownID: 'shown-tides', data: 'flash' });
  shown.post({ type: 'ready' }, 'left');
  shown.post({ type: 'ready' }, 'right');

  await waitFor(() => {
    expect([shown.listHeard('left').length, shown.listHeard('right').length]).toStrictEqual([2, 1]);
  });

  expect(shown.listHeard('left')).toContainEqual({ nixie: true, type: 'message', data: 'flash' });
});

test('it answers a page that asks for its data', async () => {
  const ctx = setupTest();
  const shown = ctx.show(ctx.layout({ page: buildMockScenePage() }));

  shown.post({ type: 'data', id: 7, url: 'https://tides.example/a' });

  await waitFor(() => {
    expect(shown.listHeard()).toStrictEqual([
      {
        nixie: true,
        type: 'data-result',
        id: 7,
        ok: true,
        value: {
          status: 200,
          type: 'text/plain',
          body: 'high',
          fetchedAt: '2030-01-01T00:00:00.000Z',
        },
      },
    ]);
  });
});

test('it sends a tap as this browser, one a second for each region', async () => {
  const ctx = setupTest();
  const shown = ctx.show(ctx.layout({ page: buildMockScenePage() }));

  shown.post({ type: 'event', name: 'lamp', data: { isOn: true }, wake: true });
  shown.post({ type: 'event', name: 'lamp', data: { isOn: false }, wake: true });

  await waitFor(() => {
    expect(ctx.stub.calls).toMatchObject([
      {
        operation: 'screens.tap',
        input: {
          shownID: 'shown-tides',
          region: 'main',
          name: 'lamp',
          data: { isOn: true },
          wantsWake: true,
        },
      },
    ]);
  });
});

test('it reports an event that the widget does not declare, and sends nothing', () => {
  const ctx = setupTest();

  const shown = ctx.show(
    ctx.layout({ page: buildMockScenePage({ events: { lamp: { type: 'boolean' } } }) }),
  );

  shown.post({ type: 'event', name: 'door', wake: false });

  expect({ errors: ctx.errors, calls: ctx.stub.calls }).toStrictEqual({
    errors: [{ shownID: 'shown-tides', revision: 1, message: 'The event door is not declared.' }],
    calls: [],
  });
});

test('it hears nothing from a window that is not the frame of the region', () => {
  const ctx = setupTest();

  ctx.show(ctx.layout({ page: buildMockScenePage() }));

  act(() => {
    globalThis.dispatchEvent(
      new MessageEvent('message', {
        source: globalThis.window,
        data: { nixie: true, type: 'event', name: 'lamp', wake: true },
      }),
    );
  });

  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it tells of a touch inside a frame, and of the errors of its page', () => {
  const ctx = setupTest();
  const shown = ctx.show(ctx.layout({ page: buildMockScenePage({ revision: 3 }) }));

  shown.post({ type: 'touch' });
  shown.post({ type: 'error', message: 'tide is not defined' });

  expect({ touches: ctx.touches.count, errors: ctx.errors }).toStrictEqual({
    touches: 1,
    errors: [{ shownID: 'shown-tides', revision: 3, message: 'tide is not defined' }],
  });
});

test('it closes a page that opened another address, and keeps one that loaded itself again', () => {
  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const ctx = setupTest();

  const shown = ctx.show(
    ctx.layout(
      { page: buildMockScenePage() },
      { region: 'side', page: buildMockScenePage({ shownID: 'shown-moon' }) },
    ),
  );

  shown.post({ type: 'ready' });
  shown.post({ type: 'ready' }, 'side');

  act(() => {
    shown.getFrame().dispatchEvent(new Event('load'));
    shown.getFrame('side').dispatchEvent(new Event('load'));
  });

  shown.post({ type: 'ready' }, 'side');

  act(() => {
    jest.advanceTimersByTime(2100);
  });

  expect({
    frames: shown.rendered.container.querySelectorAll('iframe').length,
    errors: ctx.errors,
  }).toStrictEqual({
    frames: 1,
    errors: [
      {
        shownID: 'shown-tides',
        revision: 1,
        message: 'The page tried to open another address, so it was closed.',
      },
    ],
  });
});

test('it closes a page that opened another address before it was ready', () => {
  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const ctx = setupTest();
  const shown = ctx.show(ctx.layout({ page: buildMockScenePage() }));

  act(() => {
    shown.getFrame().dispatchEvent(new Event('load'));
  });

  act(() => {
    jest.advanceTimersByTime(2100);
  });

  expect({
    frames: shown.rendered.container.querySelectorAll('iframe').length,
    errors: ctx.errors,
  }).toStrictEqual({
    frames: 0,
    errors: [
      {
        shownID: 'shown-tides',
        revision: 1,
        message: 'The page tried to open another address, so it was closed.',
      },
    ],
  });
});

test('it keeps a page that was ready before its frame had loaded', () => {
  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const ctx = setupTest();
  const shown = ctx.show(ctx.layout({ page: buildMockScenePage() }));

  shown.post({ type: 'ready' });

  act(() => {
    shown.getFrame().dispatchEvent(new Event('load'));
  });

  shown.post({ type: 'status', inputKey: 'key-1', handlers: [] });

  act(() => {
    jest.advanceTimersByTime(2100);
  });

  expect({
    frames: shown.rendered.container.querySelectorAll('iframe').length,
    errors: ctx.errors,
  }).toStrictEqual({ frames: 1, errors: [] });
});

test('it asks a page for a fresh report every 40 seconds, and tells nixie what it listens to', async () => {
  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const ctx = setupTest();
  const shown = ctx.show(ctx.layout({ page: buildMockScenePage() }));

  act(() => {
    jest.advanceTimersByTime(80_100);
  });

  // the test's DOM posts a message on a timer of its own, which the fake clock never moves
  jest.useRealTimers();
  shown.post({ type: 'status', inputKey: 'key-1', handlers: ['onMessage'] });
  shown.post({ type: 'status', inputKey: 'key-old', handlers: [] });

  await waitFor(() => {
    expect(shown.listHeard()).toHaveLength(2);
  });

  expect([...ctx.views.values()]).toStrictEqual([
    { shownID: 'shown-tides', inputKey: 'key-1', handlers: ['onMessage'] },
  ]);
});

import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../../system/test-utils/build-stub-page.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { ScreensPage } from './screens-page.tsx';
import {
  buildMockListedScreen,
  buildMockListedWidget,
} from './test-utils/build-mock-listed-screen.ts';
import type { ListedScreen, ListedWidget } from './types.ts';

function setupTest() {
  return {
    user: userEvent.setup(),

    // Shows the page in a browser whose session is session-1.
    show: (screens: readonly ListedScreen[], widgets: readonly ListedWidget[]) => {
      const stub = buildStubNixie({
        'screens.list': screens,
        'screens.list-layouts': [{ layoutID: 'lay_1', name: 'Morning', savedAt: 1 }],
        'screens.list-widgets': widgets,
        'screens.remove': null,
        'screens.forget-widget': null,
        'devices.revoke': { ended: [] },
        'devices.issue-code': { kind: 'issued', code: 'MOSS-7Q2K', expiresAtMs: 1_900_000_000_000 },
        'screens.read-widget': {
          kind: 'files',
          name: 'Tides',
          revision: 1,
          manifest: {},
          files: [
            { path: 'index.html', mediaType: 'text/html', bytes: 90 },
            { path: 'moon.png', mediaType: 'image/png', bytes: 512 },
          ],
        },
      });

      const timer = buildStubTimer();
      const page = buildStubPage();

      const rendered = renderWithRouter(<ScreensPage />, {
        nixie: { ...stub.nixie, now: timer.now, startTimer: timer.startTimer, page: page.view },
      });

      return { stub, rendered, timer, page };
    },
  };
}

test('it lists each screen by its name and what it is, and offers to remove every other one', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [
      buildMockListedScreen({
        screenID: 'scn_desk',
        name: 'Desk',
        kind: 'browser',
        sessionID: 'session-1',
      }),
      buildMockListedScreen({ screenID: 'scn_lap', name: 'Laptop', kind: 'browser' }),
      buildMockListedScreen({ isOn: false }),
    ],
    [],
  );

  await shown.rendered.findByText('This browser');

  const list = shown.rendered.getByRole('list', { name: 'Screens' });

  expect({
    rows: [...list.children].map((row) =>
      [...row.children].slice(0, 2).map((part) => part.textContent),
    ),
    removals: shown.rendered
      .getAllByRole('button', { name: /^Remove/u })
      .map((button) => button.getAttribute('aria-label')),
  }).toStrictEqual({
    rows: [
      ['Desk', 'This browser'],
      ['Laptop', 'Browser'],
      ['Hall tablet', 'Screen'],
    ],
    removals: ['Remove Laptop', 'Remove Hall tablet'],
  });
});

test('it signs a screen out once you saw which layouts go with it', async () => {
  const ctx = setupTest();
  const shown = ctx.show([buildMockListedScreen()], []);

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  await ctx.user.click(remove);
  await shown.rendered.findByText(/Morning/u);

  const asked = shown.rendered.getByRole('group').textContent;

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Remove it' }));

  await waitFor(() => {
    expect(shown.stub.calls).toContainEqual(
      expect.objectContaining({
        operation: 'devices.revoke',
        input: { sessionID: 'session-hall' },
      }),
    );
  });

  expect(asked).toStartWith('This signs Hall tablet out. Its saved layouts go for good: Morning.');
});

test('it takes a screen off the list whose sign-in has ended', async () => {
  const ctx = setupTest();
  const shown = ctx.show([buildMockListedScreen({ isSignedIn: false, sessionID: null })], []);

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  await ctx.user.click(remove);
  await shown.rendered.findByText(/Morning/u);
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Remove it' }));

  await waitFor(() => {
    expect(shown.stub.calls).toContainEqual(
      expect.objectContaining({ operation: 'screens.remove', input: { screenID: 'scn_hall' } }),
    );
  });
});

test('it signs no screen out when you keep it', async () => {
  const ctx = setupTest();
  const shown = ctx.show([buildMockListedScreen()], []);

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  await ctx.user.click(remove);
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Keep it' }));

  expect({
    offers: shown.rendered.queryAllByRole('button', { name: 'Remove Hall tablet' }).length,
    signOuts: shown.stub.calls.filter((call) => call.operation === 'devices.revoke'),
  }).toStrictEqual({ offers: 1, signOuts: [] });
});

test('it asks nixie again on another press after it said that a screen is still there', async () => {
  const ctx = setupTest();
  const shown = ctx.show([buildMockListedScreen()], []);

  shown.stub.updateResult('devices.revoke', { kind: 'invalid', issues: [] });

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  await ctx.user.click(remove);
  await shown.rendered.findByText(/Morning/u);
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Remove it' }));
  await shown.rendered.findByText(/^Hall tablet is still there\./u);

  shown.stub.updateValue('devices.revoke', { ended: [] });

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Remove it' }));

  await waitFor(() => {
    expect({
      signOuts: shown.stub.calls.filter((call) => call.operation === 'devices.revoke').length,
      alert: shown.rendered.queryByRole('alert'),
    }).toStrictEqual({ signOuts: 2, alert: null });
  });
});

test('it tells two screens with one name apart by their IDs', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [
      buildMockListedScreen({ screenID: 'scn_up' }),
      buildMockListedScreen({ screenID: 'scn_down' }),
    ],
    [],
  );

  const removals = await shown.rendered.findAllByRole('button', { name: /^Remove/u });

  expect(removals.map((button) => button.getAttribute('aria-label'))).toStrictEqual([
    'Remove Hall tablet (scn_up)',
    'Remove Hall tablet (scn_down)',
  ]);
});

test('it says that the screens did not load, and loads them again', async () => {
  const ctx = setupTest();
  const shown = ctx.show([], []);

  shown.stub.updateResult('screens.list', { kind: 'invalid', issues: [] });

  const again = await shown.rendered.findByRole('button', { name: 'Load them again' });

  const text = shown.rendered.getByRole('alert').textContent;

  shown.stub.updateValue('screens.list', [buildMockListedScreen()]);

  await ctx.user.click(again);
  await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  expect(text).toStartWith('The screens did not load.');
});

test('it gives a code that signs in a wall screen and no browser', async () => {
  const ctx = setupTest();
  const shown = ctx.show([], []);

  const get = await shown.rendered.findByRole('button', { name: 'Get a code' });

  await ctx.user.click(get);

  const code = await shown.rendered.findByLabelText('Code');

  expect({
    code: code.textContent,
    calls: shown.stub.calls.filter((call) => call.operation === 'devices.issue-code'),
  }).toStrictEqual({
    code: 'MOSS-7Q2K',

    // nixie refuses an ID beside the input, because it keeps no copy of the answer
    calls: [
      {
        operation: 'devices.issue-code',
        input: { clientActionID: expect.any(String), sessionKind: 'screen' },
      },
    ],
  });
});

test('it opens a widget down to its inputs and its files', async () => {
  const ctx = setupTest();
  const shown = ctx.show([], [buildMockListedWidget()]);

  const title = await shown.rendered.findByRole('button', { name: 'Tides' });

  await ctx.user.click(title);

  const files = await shown.rendered.findByRole('list', { name: 'Files' });

  expect({
    inputs: shown.rendered.getByLabelText('Inputs of Tides at the pier').textContent,
    files: [...files.children].map((item) => item.textContent),
    isForgettable: shown.rendered.queryByRole('button', { name: 'Forget' }) !== null,
  }).toStrictEqual({
    inputs: '{\n  "port": "North"\n}',
    files: ['index.html', 'moon.png image/png, 512 bytes'],
    isForgettable: false,
  });
});

test('it shows the source of a page as text once you open it', async () => {
  const ctx = setupTest();
  const shown = ctx.show([], [buildMockListedWidget()]);

  const title = await shown.rendered.findByRole('button', { name: 'Tides' });

  await ctx.user.click(title);

  const file = await shown.rendered.findByRole('button', { name: 'index.html' });

  shown.stub.updateValue('screens.read-widget', {
    kind: 'file',
    path: 'index.html',
    revision: 1,
    text: '<h1>High at noon</h1>',
    copiedText: null,
  });

  await ctx.user.click(file);

  const source = await shown.rendered.findByLabelText('Text of index.html');

  expect({
    text: source.textContent,
    headings: shown.rendered.queryAllByRole('heading', { name: 'High at noon' }).length,
  }).toStrictEqual({ text: '<h1>High at noon</h1>', headings: 0 });
});

test("it shows the draft's files in place of the published ones when you ask for them", async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [],
    [buildMockListedWidget({ widgetID: 'wdg_tides', revision: 2, publishedRevision: 1 })],
  );

  const title = await shown.rendered.findByRole('button', { name: 'Tides' });

  await ctx.user.click(title);
  await shown.rendered.findByRole('button', { name: 'index.html' });

  shown.stub.updateValue('screens.read-widget', {
    kind: 'files',
    name: 'Tides',
    revision: 2,
    manifest: {},
    files: [{ path: 'tides.html', mediaType: 'text/html', bytes: 95 }],
  });

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Show the draft files' }));
  await shown.rendered.findByRole('button', { name: 'tides.html' });

  expect({
    asked: shown.stub.calls
      .filter((call) => call.operation === 'screens.read-widget')
      .map((call) => call.input),
    published: shown.rendered.queryAllByRole('button', { name: 'index.html' }).length,
  }).toStrictEqual({
    asked: [
      { widgetID: 'wdg_tides', revision: 1 },
      { widgetID: 'wdg_tides', revision: 2 },
    ],
    published: 0,
  });
});

test('it keeps a retired widget when you change your mind', async () => {
  const ctx = setupTest();
  const shown = ctx.show([], [buildMockListedWidget({ isRetired: true })]);

  const title = await shown.rendered.findByRole('button', { name: 'Tides' });

  await ctx.user.click(title);
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Forget' }));
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Keep it' }));

  expect({
    offers: shown.rendered.queryAllByRole('button', { name: 'Forget' }).length,
    forgets: shown.stub.calls.filter((call) => call.operation === 'screens.forget-widget'),
  }).toStrictEqual({ offers: 1, forgets: [] });
});

test('it says to look again when a widget changed since you looked', async () => {
  const ctx = setupTest();
  const shown = ctx.show([], [buildMockListedWidget({ isRetired: true })]);

  shown.stub.updateResult('screens.forget-widget', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'list-changed' },
    sentence: 'The widget changed since you looked. Look again.',
  });

  const title = await shown.rendered.findByRole('button', { name: 'Tides' });

  await ctx.user.click(title);
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Forget' }));
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Forget it for good' }));

  const alert = await shown.rendered.findByRole('alert');

  expect(alert.textContent).toBe(
    'Tides is still there. The widget changed since you looked. Look again.',
  );
});

test('it says what goes and what stays, then forgets a retired widget with exactly the instances you saw', async () => {
  const ctx = setupTest();
  const shown = ctx.show([], [buildMockListedWidget({ isRetired: true })]);

  const title = await shown.rendered.findByRole('button', { name: 'Tides' });

  await ctx.user.click(title);
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Forget' }));

  const asked = shown.rendered.getByRole('group').textContent;

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Forget it for good' }));

  await waitFor(() => {
    expect(shown.stub.calls).toContainEqual(
      expect.objectContaining({
        operation: 'screens.forget-widget',
        input: { widgetID: 'wdg_tides', name: 'Tides', instanceIDs: ['wdi_1'] },
      }),
    );
  });

  expect(asked).toBe(
    'This erases every revision of Tides and its files for good. These instances go with it: Tides at the pier. What its pages sent and past messages stay. Restoring an older backup can bring it back. Delete older backups to prevent that.Forget it for goodKeep it',
  );
});

test('it distinguishes a disconnected display from one that is off or signed out', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [
      buildMockListedScreen({ isOnline: false, offlineSince: 1234 }),
      buildMockListedScreen({ screenID: 'desk', name: 'Desk', isOn: false }),
      buildMockListedScreen({
        screenID: 'den',
        name: 'Den',
        isSignedIn: false,
        sessionID: null,
        isOnline: false,
      }),
    ],
    [],
  );

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Desk' });

  expect({
    offline: shown.rendered.getByText('Offline since', { exact: false }).querySelector('time')
      ?.dateTime,
    off: remove.closest('li')?.textContent,
    ended: shown.rendered.getByText('Signed out').closest('li')?.textContent,
  }).toStrictEqual({
    offline: '1970-01-01T00:00:01.234Z',
    off: expect.stringContaining('Screen off'),
    ended: expect.stringContaining('Den'),
  });
});

test('it lists the current widget and size without counting a saved placement', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [
      buildMockListedScreen({
        showing: { kind: 'layout' },
        size: { width: 900, height: 500, pixelRatio: 2 },
      }),
    ],
    [
      buildMockListedWidget({
        instances: [
          {
            instanceID: 'pier',
            name: 'At the pier',
            inputs: {},
            isRetired: false,
            placements: [{ screenID: 'scn_hall', region: 'west', layout: null }],
          },
          {
            instanceID: 'bay',
            name: 'In the bay',
            inputs: {},
            isRetired: false,
            placements: [{ screenID: 'scn_hall', region: 'east', layout: 'Evening' }],
          },
        ],
      }),
    ],
  );

  await shown.rendered.findByRole('button', { name: 'Tides' });

  const list = shown.rendered.getByRole('list', { name: 'Screens' });

  expect(list).toHaveTextContent('900 × 500');
  expect(list).toHaveTextContent('At the pier (west)');
  expect(list).not.toHaveTextContent('In the bay');
});

test('it finds a widget by its instance name', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [],
    [
      buildMockListedWidget(),
      buildMockListedWidget({ widgetID: 'stars', name: 'Stars', instances: [] }),
    ],
  );

  const search = await shown.rendered.findByRole('searchbox', { name: 'Search widgets' });

  await ctx.user.type(search, 'PIER');

  expect(shown.rendered.getByRole('list', { name: 'Widgets' })).toHaveTextContent('Tides');
  expect(shown.rendered.queryByRole('button', { name: 'Stars' })).toBeNull();
});

test('it retries a failed widget list', async () => {
  const ctx = setupTest();
  const shown = ctx.show([], []);

  shown.stub.updateResult('screens.list-widgets', { kind: 'invalid', issues: [] });

  const retry = await shown.rendered.findByRole('button', { name: 'Retry widgets' });

  shown.stub.updateValue('screens.list-widgets', [buildMockListedWidget()]);

  await ctx.user.click(retry);

  const widget = await shown.rendered.findByRole('button', { name: 'Tides' });

  expect(widget).toBeInTheDocument();
});

test('it returns focus to the same screen when you cancel removal with Escape', async () => {
  const ctx = setupTest();
  const shown = ctx.show([buildMockListedScreen()], []);

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  await ctx.user.click(remove);
  await ctx.user.keyboard('{Escape}');

  expect(shown.rendered.getByRole('button', { name: 'Remove Hall tablet' })).toHaveFocus();
});

test('it lets you load the saved layouts again before removing a screen', async () => {
  const ctx = setupTest();
  const shown = ctx.show([buildMockListedScreen()], []);

  shown.stub.updateResult('screens.list-layouts', { kind: 'invalid', issues: [] });

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  await ctx.user.click(remove);

  const retry = await shown.rendered.findByRole('button', { name: 'Retry layouts' });

  const confirm = shown.rendered.getByRole('button', { name: 'Remove it' });
  const wasDisabled = confirm.hasAttribute('disabled');

  shown.stub.updateValue('screens.list-layouts', [
    { layoutID: 'night', name: 'Night sky', savedAt: 10 },
  ]);

  await ctx.user.click(retry);
  await shown.rendered.findByText(/Night sky/u);

  expect(wasDisabled).toBeTrue();
  expect(confirm).toBeEnabled();
});

test('it hides stale layouts and blocks removal while checking them again', async () => {
  const ctx = setupTest();
  const shown = ctx.show([buildMockListedScreen()], []);

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  await ctx.user.click(remove);
  await shown.rendered.findByText(/Morning/u);
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Keep it' }));

  const gate = shown.stub.hold('screens.list-layouts');

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Remove Hall tablet' }));

  const pending = {
    disabled: shown.rendered.getByRole('button', { name: 'Remove it' }).hasAttribute('disabled'),
    stale: shown.rendered.queryByText(/Morning/u)?.textContent,
    checking: shown.rendered.queryByText('Checking saved layouts…')?.textContent,
  };

  gate.resolve();

  await shown.rendered.findByText(/Morning/u);

  expect(pending).toStrictEqual({
    disabled: true,
    stale: undefined,
    checking: 'Checking saved layouts…',
  });
});

test('it avoids naming a covered widget when two placements share a region', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [buildMockListedScreen({ showing: { kind: 'layout' } })],
    [
      buildMockListedWidget({
        instances: [
          {
            instanceID: 'pier',
            name: 'At the pier',
            inputs: {},
            isRetired: false,
            placements: [{ screenID: 'scn_hall', region: 'west', layout: null }],
          },
          {
            instanceID: 'bay',
            name: 'In the bay',
            inputs: {},
            isRetired: false,
            placements: [{ screenID: 'scn_hall', region: 'west', layout: null }],
          },
        ],
      }),
    ],
  );

  await shown.rendered.findByRole('button', { name: 'Tides' });

  const list = shown.rendered.getByRole('list', { name: 'Screens' });

  expect(list).toHaveTextContent('Layout');
  expect(list).not.toHaveTextContent(/At the pier|In the bay/u);
});

test('it refreshes a resized display on request', async () => {
  const ctx = setupTest();
  const shown = ctx.show([buildMockListedScreen()], []);

  await shown.rendered.findByText('Blank');

  shown.stub.updateValue('screens.list', [
    buildMockListedScreen({ size: { width: 960, height: 600, pixelRatio: 1 } }),
  ]);

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Refresh screens' }));

  const size = await shown.rendered.findByText(/960 × 600/u);

  expect(size).toBeInTheDocument();
});

test('it refreshes an expired show once without polling', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [buildMockListedScreen({ showing: { kind: 'show', until: 60_000, fileID: null } })],
    [],
  );

  await shown.rendered.findByText('Text');

  shown.stub.updateValue('screens.list', [buildMockListedScreen({ showing: { kind: 'idle' } })]);

  act(() => {
    shown.timer.advance(60_000);
  });

  await shown.rendered.findByText('Idle');

  expect(shown.timer.countPending()).toBe(0);
});

test('it defers a hidden display refresh until the page returns', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [buildMockListedScreen({ showing: { kind: 'show', until: 60_000, fileID: null } })],
    [],
  );

  await shown.rendered.findByText('Text');

  shown.stub.updateValue('screens.list', [buildMockListedScreen({ showing: { kind: 'idle' } })]);
  shown.page.hide();

  act(() => {
    shown.timer.advance(60_000);
  });

  const reads = shown.stub.calls.filter((call) => call.operation === 'screens.list').length;

  act(() => {
    shown.page.show();
  });

  await shown.rendered.findByText('Idle');

  expect(reads).toBe(1);
});

test('it puts this browser first and distinguishes matching names beside the type', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [
      buildMockListedScreen({
        screenID: 'a245110d-acb5-4089-a993-725807060045',
        name: 'Studio',
        kind: 'browser',
      }),
      buildMockListedScreen({
        screenID: 'e45484ce-out',
        name: 'Studio',
        sessionID: null,
        isSignedIn: false,
      }),
      buildMockListedScreen({
        screenID: '8b7d04ce-16ac-41dc-a617-c3b9219057cf',
        name: 'Studio',
        kind: 'browser',
        sessionID: 'session-1',
      }),
      buildMockListedScreen({ screenID: 'e45484ce-in', name: 'Studio' }),
      buildMockListedScreen({ screenID: 'short', name: 'Studio' }),
      buildMockListedScreen({ screenID: 'other', name: 'Desk' }),
    ],
    [],
  );

  await shown.rendered.findByText('This browser');

  const list = shown.rendered.getByRole('list', { name: 'Screens' });

  expect(
    [...list.children].map((row) => [...row.children].slice(0, 2).map((part) => part.textContent)),
  ).toStrictEqual([
    ['Studio', 'This browser (8b7d04ce)'],
    ['Studio', 'Browser (a245110d)'],
    ['Studio', 'Screen (e45484ce-out)'],
    ['Studio', 'Screen (e45484ce-in)'],
    ['Studio', 'Screen (short)'],
    ['Desk', 'Screen'],
  ]);

  expect(
    shown.rendered.getByRole('button', {
      name: 'Remove Studio (a245110d-acb5-4089-a993-725807060045)',
    }),
  ).toBeInTheDocument();

  const toggle = shown.rendered.getByRole('button', { name: 'Show full ID for Studio (8b7d04ce)' });

  toggle.focus();

  await ctx.user.keyboard('{Enter}');

  const full = shown.rendered.getByText('8b7d04ce-16ac-41dc-a617-c3b9219057cf');

  expect(full).toBeVisible();

  await ctx.user.click(toggle);

  expect(full).not.toBeInTheDocument();
  expect(toggle).toHaveFocus();

  await ctx.user.click(
    shown.rendered.getByRole('button', { name: 'Remove Studio (e45484ce-out)' }),
  );

  const confirmation = await shown.rendered.findByText(/Remove Studio \(e45484ce-out\)\?/u);

  expect(confirmation).toBeVisible();
});

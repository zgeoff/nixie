import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { ScreenFeedContext } from './screen-feed-context.ts';
import { ScreensPage } from './screens-page.tsx';
import {
  buildMockListedScreen,
  buildMockListedWidget,
} from './test-utils/build-mock-listed-screen.ts';
import { buildMockScene } from './test-utils/build-mock-scene.ts';
import { buildStubScreenFeed } from './test-utils/build-stub-screen-feed.ts';
import type { ListedScreen, ListedWidget } from './types.ts';

function setupTest() {
  return {
    user: userEvent.setup(),

    // Shows the page in a browser that is itself the screen scn_desk.
    show: (screens: readonly ListedScreen[], widgets: readonly ListedWidget[]) => {
      const stub = buildStubNixie({
        'screens.list': screens,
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

      const screen = buildStubScreenFeed(
        { connection: 'open', scene: buildMockScene({ screenID: 'scn_desk' }) },
        { kind: 'refused', code: 'unavailable' },
      );

      const rendered = renderWithRouter(
        <ScreenFeedContext value={screen.feed}>
          <ScreensPage />
        </ScreenFeedContext>,
        { nixie: stub.nixie },
      );

      return { stub, rendered };
    },
  };
}

test('it lists each screen with what it is and shows, and offers to remove every other one', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [
      buildMockListedScreen({ screenID: 'scn_desk', name: 'Desk', kind: 'browser' }),
      buildMockListedScreen({ isOn: false }),
    ],
    [],
  );

  await shown.rendered.findByText('Hall tablet');

  expect({
    rows: shown.rendered.getAllByText(/ · /u, { selector: 'span' }).map((line) => line.textContent),
    removals: shown.rendered
      .getAllByRole('button', { name: /^Remove/u })
      .map((button) => button.getAttribute('aria-label')),
  }).toStrictEqual({
    rows: ['This browser · Shows nothing', 'Wall screen · Off'],
    removals: ['Remove Hall tablet'],
  });
});

test('it signs a screen out once you saw which layouts go with it', async () => {
  const ctx = setupTest();

  const shown = ctx.show(
    [buildMockListedScreen({ savedLayouts: [{ layoutID: 'lay_1', name: 'Morning', savedAt: 1 }] })],
    [],
  );

  const remove = await shown.rendered.findByRole('button', { name: 'Remove Hall tablet' });

  await ctx.user.click(remove);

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
  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Remove it' }));

  await waitFor(() => {
    expect(shown.stub.calls).toContainEqual(
      expect.objectContaining({ operation: 'screens.remove', input: { screenID: 'scn_hall' } }),
    );
  });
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

test('it forgets a retired widget with exactly the instances you saw', async () => {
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

  expect(asked).toInclude('These instances go with it: Tides at the pier.');
});

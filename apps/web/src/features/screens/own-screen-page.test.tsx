import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { OwnScreenPage } from './own-screen-page.tsx';
import { ScreenFeedContext } from './screen-feed-context.ts';
import { buildMockScene } from './test-utils/build-mock-scene.ts';
import { buildStubScreenFeed } from './test-utils/build-stub-screen-feed.ts';
import type { ScreenState } from './types.ts';

function setupTest() {
  const stub = buildStubNixie({ 'screens.switch': { isOn: true } });

  return {
    stub,
    user: userEvent.setup(),
    show: async (state: ScreenState) => {
      const screen = buildStubScreenFeed(state, { kind: 'refused', code: 'FAILED' });

      const rendered = renderWithRouter(
        <ScreenFeedContext value={screen.feed}>
          <OwnScreenPage />
        </ScreenFeedContext>,
        { nixie: stub.nixie },
      );

      await rendered.findByRole('link', { name: 'Full window' });

      return rendered;
    },
  };
}

test('it draws what the screen of this browser shows', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show({
    connection: 'open',
    scene: buildMockScene({ idle: [{ kind: 'markdown', text: '# Saturday' }] }),
  });

  expect({
    headings: rendered.getAllByRole('heading').map((heading) => heading.textContent),
    notes: rendered.queryAllByRole('status').length,
  }).toStrictEqual({ headings: ["This browser's screen", 'Saturday'], notes: 0 });
});

test('it keeps what the screen showed while the connection is away, and says that it connects', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show({
    connection: 'connecting',
    scene: buildMockScene({ idle: [{ kind: 'markdown', text: '# Saturday' }] }),
  });

  expect({
    headings: rendered.getAllByRole('heading').map((heading) => heading.textContent),
    note: rendered.getByRole('status').textContent,
  }).toStrictEqual({
    headings: ["This browser's screen", 'Saturday'],
    note: 'Connecting to nixie…',
  });
});

test('it says that the screen of this browser is off, and switches it on', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show({ connection: 'open', scene: buildMockScene({ isOn: false }) });

  await ctx.user.click(rendered.getByRole('button', { name: 'Switch on screen' }));

  expect({
    text: rendered.queryAllByText(/^This screen is off/u).length,
    calls: ctx.stub.calls,
  }).toStrictEqual({
    text: 1,
    calls: [
      { operation: 'screens.switch', input: { isOn: true }, clientActionID: expect.any(String) },
    ],
  });
});

test('it explains how to put something on a blank browser screen', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show({ connection: 'open', scene: buildMockScene() });

  expect(rendered.getByRole('link', { name: 'Full window' })).toHaveAttribute('href', '/screen');
  expect(rendered.getByRole('link', { name: 'All screens' })).toHaveAttribute('href', '/screens');
  expect(rendered.getByText('Nothing on this screen yet')).toBeVisible();
  expect(rendered.getByText(/Ask nixie/u)).toHaveTextContent('Hall tablet');
});

import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { TinkerPage } from './tinker-page.tsx';

function setupTest() {
  return { user: userEvent.setup(), nixie: buildStubNixie({}).nixie };
}

test('it finds a setting by words from its group, its page and the setting itself', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<TinkerPage />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'garden',
        area: 'Stuff',
        nav: [{ label: 'Garden', to: '/garden' }],
        settings: { label: 'Watering', to: '/watering' },
        settingsGroup: 'Connections',
      },
      {
        name: 'lighting',
        area: 'Tinker',
        group: 'Connections',
        nav: [{ label: 'Lights', to: '/lights' }],
      },
    ],
  });

  const search = await rendered.findByRole('searchbox');

  await ctx.user.type(search, '  WATER  conN garden ');

  const results = within(rendered.getByRole('list', { name: 'Connections' }));

  expect(results.getByRole('link', { name: 'Watering' })).toHaveAttribute('href', '/watering');
  expect(results.queryByRole('link', { name: 'Lights' })).toBeNull();
  expect(rendered.getByRole('status')).toHaveTextContent('1 match');
});

test('it searches the displayed group for a module that gives no group name', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<TinkerPage />, {
    nixie: ctx.nixie,
    modules: [
      { name: 'shed', area: 'Stuff' },
      {
        name: 'lamps',
        nav: [
          { label: 'Lamps', to: '/lamps' },
          { label: 'Timer', to: '/timer' },
        ],
      },
    ],
  });

  const search = await rendered.findByRole('searchbox');

  await ctx.user.type(search, 'Other');

  const results = within(rendered.getByRole('list', { name: 'Other' }));

  expect(results.getAllByRole('link').map((link) => link.textContent)).toStrictEqual([
    'Lamps',
    'Timer',
  ]);

  expect(rendered.getByRole('status')).toHaveTextContent('2 matches');
});

test('it keeps the search ready to type again when you clear a miss', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<TinkerPage />, {
    nixie: ctx.nixie,
    modules: [{ name: 'lamps', area: 'Tinker', nav: [{ label: 'Lamps', to: '/lamps' }] }],
  });

  const search = await rendered.findByRole('searchbox');

  const status = rendered.getByRole('status');

  await ctx.user.type(search, 'lamps');

  expect(status).toHaveTextContent('1 match');

  await ctx.user.clear(search);
  await ctx.user.type(search, 'sand');
  await rendered.findByText(/No settings match/u);

  const miss = status.textContent;

  await ctx.user.click(rendered.getByRole('button', { name: 'Clear the search' }));

  expect(search).toHaveFocus();
  expect(miss).toInclude('No settings match');
  expect(status).toBeEmptyDOMElement();
  expect(search).toHaveValue('');
  expect(rendered.getByRole('link', { name: 'Lamps' })).toBeVisible();
});

test('it finds settings by their controls without listing the old destinations twice', async () => {
  const ctx = setupTest();

  const page = renderWithRouter(<TinkerPage />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'permissions',
        area: 'Tinker',
        nav: [
          { label: 'Notices', to: '/notices' },
          { label: 'Device permissions', to: '/permissions' },
        ],
        settingsPanels: [
          {
            page: { label: 'General', to: '/general', group: 'Assistant' },
            words: 'Quiet hours, notices',
            from: '/notices',
            Content: () => null,
          },
          {
            page: { label: 'This browser', to: '/this-browser', group: 'Devices and sign-in' },
            words: 'Device permissions, microphone',
            from: '/permissions',
            Content: () => null,
          },
        ],
      },
    ],
  });

  const search = await page.findByRole('searchbox');

  expect(page.getAllByRole('link')).toHaveLength(2);

  await ctx.user.type(search, 'quiet hours');

  expect(page.getByRole('link', { name: 'General' })).toHaveAttribute('href', '/general');
  expect(page.getByRole('status')).toHaveTextContent('1 match');

  await ctx.user.clear(search);
  await ctx.user.type(search, 'microphone');

  expect(page.getByRole('link', { name: 'This browser' })).toHaveAttribute('href', '/this-browser');
  expect(page.getByRole('status')).toHaveTextContent('1 match');

  await ctx.user.clear(search);
  await ctx.user.type(search, 'auto-lock');

  expect(page.getByRole('status')).toHaveTextContent('No settings match');
});

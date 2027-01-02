import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { buildNavigation } from './build-navigation.ts';
import { PhoneLinks, SectionLinks } from './section-links.tsx';

function setupTest() {
  return { user: userEvent.setup(), nixie: buildStubNixie({}).nixie };
}

test('it marks only the subpage as current on a phone when its parent needs an exact match', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <PhoneLinks
      section={{
        label: 'Stuff',
        to: '/garden',
        entries: [
          { label: 'Garden', to: '/garden', exact: true },
          { label: 'Tools', to: '/garden/tools' },
        ],
      }}
    />,
    { nixie: ctx.nixie },
  );

  const tools = await rendered.findByRole('link', { name: 'Tools' });

  await ctx.user.click(tools);
  await rendered.findByRole('link', { name: 'Tools', current: 'page' });

  expect(
    rendered.getAllByRole('link', { current: 'page' }).map((link) => link.textContent),
  ).toStrictEqual(['Tools']);
});

test('it lists the page in a grouped sidebar once and keeps its neighbours', async () => {
  const ctx = setupTest();

  const modules = [
    {
      name: 'garden',
      area: 'Stuff',
      group: 'Garden',
      nav: [{ label: 'Tools', to: '/tools' }],
      Sidebar: () => <a href="/tools">Tools</a>,
    },
    { name: 'plants', area: 'Stuff', group: 'Garden', nav: [{ label: 'Plants', to: '/plants' }] },
  ] as const;

  const section = buildNavigation(modules, '/tools').current;

  invariant(section !== undefined, 'the tools belong to Stuff');

  const rendered = renderWithRouter(<SectionLinks section={section} />, {
    nixie: ctx.nixie,
    modules,
  });

  const links = await rendered.findAllByRole('link');

  expect(links.map((link) => link.textContent)).toStrictEqual(['Tools', 'Plants']);
});

test('it marks a page that needs an exact match as current whatever its address asks for', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <SectionLinks
      section={{
        label: 'Stuff',
        to: '/garden',
        entries: [{ label: 'Garden', to: '/garden', exact: true }],
      }}
    />,
    { nixie: ctx.nixie },
  );

  await rendered.findByRole('link', { name: 'Garden' });

  await act(() => rendered.router.navigate({ href: '/garden?bed=3' }));

  const garden = await rendered.findByRole('link', { current: 'page' });

  expect(garden).toHaveTextContent('Garden');
});

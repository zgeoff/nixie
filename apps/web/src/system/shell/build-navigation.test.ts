import { expect, test } from 'bun:test';
import { buildNavigation } from './build-navigation.ts';

test('it omits unavailable areas and matches a deep link by whole path segments', () => {
  const nav = buildNavigation(
    [
      { name: 'garden', area: 'Stuff', nav: [{ label: 'Garden', to: '/garden' }] },
      { name: 'gardener', area: 'Friends', nav: [{ label: 'Gardener', to: '/gardener' }] },
      { name: 'empty', area: 'Brain' },
    ],
    '/gardener/bed',
  );

  expect(nav.areas.map((item) => item.label)).toStrictEqual(['Gossip', 'Stuff', 'Friends']);
  expect(nav.current?.label).toBe('Friends');
  expect(nav.current?.entries.map((item) => item.label)).toStrictEqual(['Gardener']);
});

test('it keeps home separate from the thread list and links to failures', () => {
  const modules = [
    {
      name: 'porch',
      area: 'Yap',
      nav: [
        { label: 'Home', to: '/', exact: true },
        { label: 'Threads', to: '/threads' },
      ],
    },
  ] as const;

  expect(buildNavigation(modules, '/').current?.label).toBe('Yap');
  expect(buildNavigation(modules, '/threads/abc').current?.label).toBe('Yap');
  expect(buildNavigation(modules, '/failures').current?.label).toBe('Gossip');
});

test('it groups setup in Tinker only for features the installation includes', () => {
  const module = {
    name: 'garden',
    area: 'Stuff',
    nav: [{ label: 'Garden', to: '/garden' }],
    settings: { label: 'Watering', to: '/settings/watering' },
    settingsGroup: 'Connections',
  } as const;

  const nav = buildNavigation([module], '/settings/watering');

  expect(nav.current?.label).toBe('Tinker');

  expect(nav.current?.entries).toStrictEqual([
    { ...module.settings, group: 'Connections', source: 'Garden' },
  ]);

  expect(buildNavigation([module], '/garden').current?.entries).toStrictEqual(module.nav);

  expect(
    buildNavigation([{ name: 'studio', area: 'Stuff' }], '/settings/watering').current,
  ).toBeUndefined();
});

test('it groups related settings once and keeps the old pages when no group is installed', () => {
  const page = { label: 'General', to: '/general', group: 'Assistant' };

  const hours = {
    name: 'hours',
    area: 'Tinker',
    nav: [{ label: 'Hours', to: '/hours' }],
  } as const;

  const limit = {
    name: 'limit',
    area: 'Yap',
    settings: { label: 'Limit', to: '/limit' },
  } as const;

  const modules = [
    {
      ...hours,
      settingsPanels: [{ page, from: '/hours', words: 'Quiet hours', Content: () => null }],
    },
    {
      ...limit,
      settingsPanels: [{ page, from: '/limit', words: 'Wake limit', Content: () => null }],
    },
  ];

  const grouped = buildNavigation(modules, '/general');

  expect(grouped.current?.label).toBe('Tinker');
  expect(grouped.current?.entries).toStrictEqual([{ ...page, source: 'Quiet hours Wake limit' }]);

  expect(
    buildNavigation([hours, limit], '/limit').current?.entries.map((entry) => entry.to),
  ).toStrictEqual(['/hours', '/limit']);
});

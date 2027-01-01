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

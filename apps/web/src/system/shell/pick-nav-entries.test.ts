import { expect, test } from 'bun:test';
import { pickNavEntries } from './pick-nav-entries.ts';

test('it puts the home page first, then the system pages, then the other modules in build order', () => {
  expect(
    pickNavEntries([
      { name: 'garden', nav: [{ label: 'Garden', to: '/garden' }] },
      { name: 'porch', nav: [{ label: 'Porch', to: '/', exact: true }] },
      { name: 'shed', nav: [{ label: 'Shed', to: '/shed' }] },
    ]),
  ).toStrictEqual([
    { label: 'Porch', to: '/', exact: true },
    { label: 'Approvals', to: '/approvals' },
    { label: 'Activity', to: '/activity' },
    { label: 'Lock', to: '/lock' },
    { label: 'Locked secrets', to: '/locked-secrets' },
    { label: 'Garden', to: '/garden' },
    { label: 'Shed', to: '/shed' },
  ]);
});

test('it shows only the system pages when the build lists no module', () => {
  expect(pickNavEntries([])).toStrictEqual([
    { label: 'Approvals', to: '/approvals' },
    { label: 'Activity', to: '/activity' },
    { label: 'Lock', to: '/lock' },
    { label: 'Locked secrets', to: '/locked-secrets' },
  ]);
});

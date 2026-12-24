import type { NavEntry, WebModule } from '../modules/types.ts';

const systemEntries: readonly NavEntry[] = [
  { label: 'Approvals', to: '/approvals' },
  { label: 'Activity', to: '/activity' },
  { label: 'Lock', to: '/lock' },
  { label: 'Locked secrets', to: '/locked-secrets' },
];

// The bar's entries: the home page's entry first, then the system's pages, then every other
// module's pages in the order the build lists them.
export function pickNavEntries(modules: readonly WebModule[]): readonly NavEntry[] {
  const entries = modules.flatMap((module) => module.nav ?? []);

  return [
    ...entries.filter((entry) => entry.to === '/'),
    ...systemEntries,
    ...entries.filter((entry) => entry.to !== '/'),
  ];
}

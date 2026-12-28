import type { NavEntry, WebModule } from '../modules/types.ts';

const systemEntries: readonly NavEntry[] = [
  { label: 'Approvals', to: '/approvals' },
  { label: 'Activity', to: '/activity' },
];

// The bar's entries: the one that holds the home page first, then the system's pages, then every other
// module's pages in the order the build lists them.
export function pickNavEntries(modules: readonly WebModule<string>[]): readonly NavEntry[] {
  const entries = modules.flatMap((module) => module.nav ?? []);

  return [
    ...entries.filter((entry) => entry.holdsHome === true),
    ...systemEntries,
    ...entries.filter((entry) => entry.holdsHome !== true),
  ];
}

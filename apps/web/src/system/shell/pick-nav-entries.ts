import type { NavEntry, WebModule } from '../modules/types.ts';

const systemEntries: readonly NavEntry[] = [
  { label: 'Approvals', to: '/approvals' },
  { label: 'Activity', to: '/activity' },
];

// The bar's entries: the home page's entry first, then the system's pages, then every other
// module's pages in the order the build lists them.
export function pickNavEntries(modules: readonly WebModule<string>[]): readonly NavEntry[] {
  const entries = modules.flatMap((module) => [
    ...(module.nav ?? []),
    ...(module.settings === undefined ? [] : [module.settings]),
  ]);

  return [
    ...entries.filter((entry) => entry.to === '/'),
    ...systemEntries,
    ...entries.filter((entry) => entry.to !== '/'),
  ];
}

import type { NavArea, NavEntry, WebModule } from '../modules/types.ts';
import { pickNavEntries } from './pick-nav-entries.ts';

interface SectionLink extends NavEntry {
  readonly group?: string;
  readonly source?: string;
}

export interface Section {
  readonly label: NavArea;
  readonly to: string;
  readonly entries: readonly SectionLink[];
}

const order: readonly NavArea[] = ['Yap', 'Gossip', 'Brain', 'Stuff', 'Friends', 'Tinker'];

// Keep the distribution's choice of pages even when the session can only see part of it.
export function buildNavigation(modules: readonly WebModule<string>[], pathname: string) {
  const entries = pickNavEntries(modules);
  const grouped = modules.some((module) => module.area !== undefined);
  const areas: Section[] = [];

  if (grouped) {
    for (const label of order) {
      const links: SectionLink[] =
        label === 'Gossip'
          ? [
              { label: 'Activity', to: '/activity' },
              { label: 'Approvals', to: '/approvals' },
              { label: 'Failures', to: '/failures' },
            ]
          : [];

      for (const module of modules) {
        if ((module.area ?? 'Tinker') !== label) {
          continue;
        }

        for (const entry of module.nav ?? []) {
          const link = module.group === undefined ? entry : { ...entry, group: module.group };

          links.push(link);
        }
      }

      if (label === 'Tinker') {
        links.push(...collectSettings(modules));
      }

      const [first] = links;

      if (first !== undefined) {
        areas.push({ label, to: first.to, entries: links });
      }
    }
  }

  const current =
    areas.find(
      (section) =>
        (section.label === 'Tinker' && pathname === '/tinker') ||
        section.entries.some(
          (link) =>
            link.to === pathname || (link.exact !== true && pathname.startsWith(`${link.to}/`)),
        ),
    ) ?? (pathname === '/' ? areas.find((section) => section.label === 'Gossip') : undefined);

  return { areas, current, entries };
}

function collectSettings(modules: readonly WebModule<string>[]): SectionLink[] {
  const links: SectionLink[] = [];

  for (const module of modules) {
    if (module.settings !== undefined) {
      links.push({
        ...module.settings,
        group: module.settingsGroup ?? 'Other',
        source: module.nav?.[0]?.label ?? module.settings.label,
      });
    }
  }

  return links;
}

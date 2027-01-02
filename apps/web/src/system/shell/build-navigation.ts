import type { NavArea, NavEntry, WebModule } from '../modules/types.ts';
import { collectSettingsPages } from './collect-settings-pages.ts';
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
  const pages = collectSettingsPages(modules);

  const replaced = new Set(pages.flatMap((page) => page.panels.map((panel) => panel.from)));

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

      const shown = links.filter((link) => !replaced.has(link.to));

      if (label === 'Tinker') {
        shown.unshift(
          ...pages.map((settings) => ({
            label: settings.page.label,
            to: settings.page.to,
            group: settings.page.group,
            source: settings.panels.map((panel) => panel.words).join(' '),
          })),
        );
      }

      const [first] = shown;

      if (first !== undefined) {
        areas.push({ label, to: first.to, entries: shown });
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

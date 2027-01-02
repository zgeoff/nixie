import type { SettingsPanel, WebModule } from '../modules/types.ts';

export interface SettingsPage {
  readonly page: SettingsPanel['page'];
  readonly panels: readonly SettingsPanel[];
}

export function collectSettingsPages(modules: readonly WebModule<string>[]): SettingsPage[] {
  const panels = modules.flatMap((module) => module.settingsPanels ?? []);
  const pages: SettingsPage[] = [];

  for (const entries of Map.groupBy(panels, (panel) => panel.page.to).values()) {
    const [first] = entries;

    if (first !== undefined) {
      pages.push({
        page: first.page,
        panels: entries.toSorted((left, right) => (left.order ?? 0) - (right.order ?? 0)),
      });
    }
  }

  return pages;
}

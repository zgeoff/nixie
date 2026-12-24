import type { ReleaseChanges } from './collect-release-changes.ts';

// What the release notes say below the list of changes: the images, by version and digest, then what
// an upgrade does.
export function buildReleaseNotes(images: readonly string[], changes: ReleaseChanges): string {
  const sections = [
    buildSection('Images', images),
    buildSection(
      'Migrations that the first start runs',
      changes.migrations.map((migration) => `${migration.owner}: ${migration.name}`),
    ),
    buildSection('New settings', changes.addedSettings),
    buildSection(
      'Settings that are gone, which nixie now refuses in config.yaml',
      changes.removedSettings,
    ),
  ];

  return sections.join('');
}

function buildSection(title: string, items: readonly string[]): string {
  return items.length === 0
    ? ''
    : `\n## ${title}\n\n${items.map((item) => `- \`${item}\`\n`).join('')}`;
}

import type { ReleaseChanges } from './collect-release-changes.ts';
import { formatTaggedImage } from './format-tagged-image.ts';

export interface ReleaseFacts {
  readonly version: string;
  readonly commit: string;

  // Each as <repository>@sha256:<digest>.
  readonly images: Readonly<Record<'nixie' | 'backup' | 'code' | 'computer' | 'draw', string>>;
  readonly changes: ReleaseChanges;
}

// The facts of the release notes, for a script that deploys the release.
export function buildReleaseJSON(facts: ReleaseFacts) {
  const changes = facts.changes;

  return {
    format: 2,
    version: facts.version,
    tag: `v${facts.version}`,
    commit: facts.commit,
    images: {
      nixie: formatTaggedImage(facts.images.nixie, facts.version),
      backup: formatTaggedImage(facts.images.backup, facts.version),
      code: formatTaggedImage(facts.images.code, facts.version),
      computer: formatTaggedImage(facts.images.computer, facts.version),
      draw: formatTaggedImage(facts.images.draw, facts.version),
    },
    since: changes.since,
    migrations: changes.migrations,
    settings: {
      asset: 'config.schema.json',
      added: changes.addedSettings,
      removed: changes.removedSettings,
    },
  };
}

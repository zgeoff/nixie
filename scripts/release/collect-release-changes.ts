import { isRecord } from '@zgeoff/std';

export interface ReleaseFiles {
  // The text of apps/nixie/src/schema/revisions.txt: one line per migration.
  readonly revisions: string;

  // The text of apps/nixie/config.schema.json.
  readonly configSchema: string;
}

export interface ReleaseChanges {
  // The tag of the release before, or null when none of this line came before.
  readonly since: string | null;
  readonly migrations: readonly { readonly owner: string; readonly name: string }[];
  readonly addedSettings: readonly string[];
  readonly removedSettings: readonly string[];
}

// What a release changes for a deployment: the migrations that its first start runs, and the settings
// that came and went. The first release of this line changes nothing, because every store is new.
export function collectReleaseChanges(
  now: ReleaseFiles,
  last: (ReleaseFiles & { readonly tag: string }) | null,
): ReleaseChanges {
  if (last === null) {
    return { since: null, migrations: [], addedSettings: [], removedSettings: [] };
  }

  const ran = new Set(listLines(last.revisions));

  const settings = listSettings(now.configSchema);
  const lastSettings = listSettings(last.configSchema);

  return {
    since: last.tag,
    migrations: listLines(now.revisions)
      .filter((line) => !ran.has(line))
      .map((line) => {
        const [owner = '', , name = ''] = line.split(' ');

        return { owner, name };
      }),
    addedSettings: settings.filter((key) => !lastSettings.includes(key)),
    removedSettings: lastSettings.filter((key) => !settings.includes(key)),
  };
}

function listLines(text: string): readonly string[] {
  return text.split('\n').filter((line) => line !== '');
}

function listSettings(schema: string): readonly string[] {
  const parsed: unknown = JSON.parse(schema);
  const properties = isRecord(parsed) ? parsed['properties'] : undefined;

  if (!isRecord(properties)) {
    throw new TypeError('the schema of the settings file lists no properties');
  }

  return Object.keys(properties);
}

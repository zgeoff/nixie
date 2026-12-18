import type {
  ConversionItem,
  ConversionReport,
  ConversionSession,
  FeatureImporter,
} from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import { collectModelsConversion } from './collect-models-conversion.ts';
import { readV1ModelsSection } from './read-v1-models-section.ts';
import type { ProfileChoice } from './types.ts';

export interface V1ModelsOptions {
  // the config.yaml v1 started with, which held its model profiles; null when none was given
  readonly v1ConfigFile: string | null;
}

// Converts what v1's conversation and tasks ran on, through models.choose, as the owner. v1 kept it in its
// config file, not its store, so the importer claims no table. A role waits until the user connects its
// provider, because no key comes over.
export function v1Models(options: V1ModelsOptions): FeatureImporter {
  return {
    name: 'models',
    tables: [],
    check: async () => {
      const section = await readV1ModelsSection(options.v1ConfigFile);

      return section.kind === 'unreadable'
        ? [{ code: 'v1-config-unreadable', detail: section.detail }]
        : [];
    },
    run: () => Promise.resolve({ counts: {}, accounted: {}, excluded: [] }),
    convert: (_source, session) => runModelsConversion(options, session),
    verify: () => Promise.resolve([]),
  };
}

async function runModelsConversion(
  options: V1ModelsOptions,
  session: ConversionSession,
): Promise<ConversionReport> {
  const section = await readV1ModelsSection(options.v1ConfigFile);

  if (section.kind !== 'read') {
    return {
      applied: [],
      pending: [],
      unrepresentable: [
        {
          what: 'models',
          detail:
            'no v1 config file was read, so no model choice came over: choose the models in the app',
        },
      ],
    };
  }

  const conversion = collectModelsConversion(section.models);
  const applied: ConversionItem[] = [];
  const pending: ConversionItem[] = [];
  const choices: Record<string, ProfileChoice['choice']> = {};
  const unrepresentable: ConversionItem[] = [...conversion.unrepresentable];

  if (section.hasSpendStop) {
    unrepresentable.push({
      what: 'spendStop',
      detail:
        "v2 has no model gateway to price replies, so each reply is priced from nixie's own list of models",
    });
  }

  const roles = conversion.roles;

  for (const role of ['conversation', 'task'] as const) {
    const named = roles[role];
    const picked = conversion.profiles.find((profile) => profile.profileID === named);

    if (picked !== undefined) {
      choices[role] = picked.choice;

      unrepresentable.push(...collectGaps(picked));
    } else if (named !== null) {
      unrepresentable.push({
        what: `models.roles.${role}`,
        detail: "the profile it names didn't come over, so choose its model in the app",
      });
    }
  }

  for (const profile of conversion.profiles) {
    if (profile.profileID !== roles.conversation && profile.profileID !== roles.task) {
      unrepresentable.push({
        what: `models.profiles.${profile.profileID}`,
        detail: 'nothing ran on it, and v2 keeps no profile that nothing runs on',
      });
    }
  }

  // One action for each role, so a model that v2 can't offer stops only its own.
  for (const [role, choice] of Object.entries(choices)) {
    const what = `models.roles.${role}`;

    const result = await session.act('owner', 'models.choose', { [role]: choice });

    match(result)
      .with({ kind: 'done' }, () => {
        applied.push({
          what,
          detail: `on ${choice.provider}. No key came over, so connect it in the app`,
        });
      })
      .with({ kind: 'asked' }, () => {
        pending.push({ what, detail: 'waits for the owner to approve it' });
      })
      .with({ kind: 'refused' }, { kind: 'denied' }, { kind: 'invalid' }, (failed) => {
        unrepresentable.push({ what, detail: failed.detail });
      })
      .exhaustive();
  }

  return { applied, pending, unrepresentable };
}

const DROPPED_DETAILS: Readonly<Record<string, string>> = {
  images: 'v2 has no image limit for each model',
  tool_search: 'v2 has no tool search setting for each model',
  cache_ttl: 'set cacheLifetime on the provider in the distribution',
  provider_pin: 'set endpoints on openRouter in the distribution',
};

// The settings that an applied profile leaves behind.
function collectGaps(profile: ProfileChoice): ConversionItem[] {
  return profile.dropped.map((key) => ({
    what: `models.profiles.${profile.profileID}.${key}`,
    detail: DROPPED_DETAILS[key] ?? 'v2 has no such setting',
  }));
}

import type {
  ConversionItem,
  ConversionReport,
  ConversionSession,
  FeatureImporter,
} from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import { collectModelsConversion } from './collect-models-conversion.ts';
import { readV1ModelsSection } from './read-v1-models-section.ts';
import type { ProfileChange } from './types.ts';

export interface V1ModelsOptions {
  // the config.yaml v1 started with, which held its model profiles; null when none was given
  readonly v1ConfigFile: string | null;
}

// Converts v1's model profiles, roles and prices through the models operations, as the owner. v1
// kept them in its config file, not its store, so the importer claims no table.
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

interface ProfileOutcomes {
  readonly applied: Set<string>;
  readonly pending: Set<string>;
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
            'no v1 config file was read, so no model profile, role or price came over: set them in the app',
        },
      ],
    };
  }

  const conversion = collectModelsConversion(section.models);
  const applied: ConversionItem[] = [];
  const pending: ConversionItem[] = [];
  const unrepresentable: ConversionItem[] = [...conversion.unrepresentable];

  if (section.hasSpendStop) {
    unrepresentable.push({
      what: 'spendStop',
      detail:
        "v2 has no model gateway to price replies, so each reply is priced from its profile's own prices",
    });
  }

  const outcomes: ProfileOutcomes = { applied: new Set(), pending: new Set() };

  for (const change of conversion.profiles) {
    const what = `models.profiles.${change.profileID}`;

    const result = await session.act('owner', 'models.set-profile', change.input);

    match(result)
      .with({ kind: 'done' }, () => {
        outcomes.applied.add(change.profileID);

        applied.push({
          what,
          detail: "on the deployment's model binding; its v1 credential reference was not read",
        });

        unrepresentable.push(...collectProfileGaps(what, change));
      })
      .with({ kind: 'asked' }, () => {
        outcomes.pending.add(change.profileID);
        pending.push({ what, detail: 'waits for the owner to approve it' });
      })
      .with({ kind: 'refused' }, { kind: 'denied' }, { kind: 'invalid' }, (failed) => {
        unrepresentable.push({ what, detail: failed.detail });
      })
      .exhaustive();
  }

  const report = { pending, unrepresentable };

  const roles = {
    ...pickRole('conversation', conversion.roles.conversation, outcomes, report),
    ...pickRole('task', conversion.roles.task, outcomes, report),
  };

  if (Object.keys(roles).length === 0) {
    return { applied, pending, unrepresentable };
  }

  const result = await session.act('owner', 'models.set-roles', roles);

  match(result)
    .with({ kind: 'done' }, () => {
      applied.push({ what: 'models.roles', detail: `set ${Object.keys(roles).join(' and ')}` });
    })
    .with({ kind: 'asked' }, () => {
      pending.push({ what: 'models.roles', detail: 'waits for the owner to approve it' });
    })
    .with({ kind: 'refused' }, { kind: 'denied' }, { kind: 'invalid' }, (failed) => {
      unrepresentable.push({ what: 'models.roles', detail: failed.detail });
    })
    .exhaustive();

  return { applied, pending, unrepresentable };
}

const DROPPED_DETAILS: Readonly<Record<string, string>> = {
  images: 'v2 has no per-profile image limits',
  tool_search: 'v2 has no per-profile tool search setting',
};

// What an applied profile leaves behind: settings v2 has no form for, and missing prices, which
// leave a task with a dollar limit unable to run on it.
function collectProfileGaps(what: string, change: ProfileChange): ConversionItem[] {
  const gaps = change.dropped.map((key) => ({
    what: `${what}.${key}`,
    detail: DROPPED_DETAILS[key] ?? 'v2 has no such setting',
  }));

  return change.isUnpriced
    ? [
        ...gaps,
        {
          what: `${what}.prices`,
          detail:
            'came over with no prices, so v2 prices none of its replies and a task with a dollar limit cannot run on it: set its prices in the app',
        },
      ]
    : gaps;
}

interface RoleReport {
  readonly pending: ConversionItem[];
  readonly unrepresentable: ConversionItem[];
}

// A role comes over only when the profile it names did. One whose profile waits for approval waits
// too; otherwise it runs on its v2 fallback.
function pickRole(
  role: 'conversation' | 'task',
  profileID: string | null,
  outcomes: ProfileOutcomes,
  report: RoleReport,
): Readonly<Record<string, string>> {
  if (profileID === null) {
    return {};
  }

  if (outcomes.applied.has(profileID)) {
    return { [role]: profileID };
  }

  if (outcomes.pending.has(profileID)) {
    report.pending.push({
      what: `models.roles.${role}`,
      detail:
        'its profile waits for the owner to approve it: choose that profile for the role once it is approved',
    });

    return {};
  }

  report.unrepresentable.push({
    what: `models.roles.${role}`,
    detail: "the profile it names didn't come over, so the role runs on its v2 fallback",
  });

  return {};
}

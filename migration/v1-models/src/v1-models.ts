import type {
  ConversionItem,
  ConversionReport,
  ConversionSession,
  FeatureImporter,
} from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import { collectModelsConversion } from './collect-models-conversion.ts';
import { readV1ModelsSection } from './read-v1-models-section.ts';

export interface V1ModelsOptions {
  // the config.yaml v1 started with, which held its model profiles; null when none was given
  readonly v1ConfigFile: string | null;
}

// Converts v1's model profiles and roles as the owner. A model of nixie's own list keeps the list's
// prices, and any other brings v1's. v1 kept them in its config file, not its store, so the importer
// claims no table.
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
          detail: 'no v1 config file was read, so no model came over: choose them in the app',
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
        "v2 has no model gateway to price replies, so each reply is priced from nixie's own list, or from the price that you set for a model",
    });
  }

  const toConnect = new Set<string>();

  for (const change of conversion.changes) {
    const result = await session.act('owner', change.operation, change.input);

    match(result)
      .with({ kind: 'done' }, () => {
        toConnect.add(change.provider);
        applied.push({ what: change.what, detail: `on the provider ${change.provider}` });

        if (change.note !== undefined) {
          unrepresentable.push(change.note);
        }
      })
      .with({ kind: 'asked' }, () => {
        toConnect.add(change.provider);
        pending.push({ what: change.what, detail: 'waits for the owner to approve it' });

        if (change.note !== undefined) {
          pending.push({ ...change.note, detail: `once you approve it: ${change.note.detail}` });
        }
      })
      .with({ kind: 'refused' }, { kind: 'denied' }, { kind: 'invalid' }, (failed) => {
        unrepresentable.push({ what: change.what, detail: failed.detail });
      })
      .exhaustive();
  }

  for (const provider of toConnect) {
    pending.push({
      what: `models.connect.${provider}`,
      detail: 'the import brings no key: connect this provider in the app',
    });
  }

  return { applied, pending, unrepresentable };
}

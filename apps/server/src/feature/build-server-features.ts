import type { FeatureID } from '@heynixie/contract';
import type { ArmedDefinition } from '@heynixie/triggers/source';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import type { ServerPartValues } from '../part/server-part-values';
import type { PartDeclaration } from '../types';
import { collectLiveFeatures } from './collect-live-features';
import type { ServerFeature } from './types';

export function buildServerFeatures<Entry extends ServerFeature>(features: readonly Entry[]) {
  const parts = features.map((feature) => feature.part);
  const install = features.flatMap((feature) => feature.install);

  assertUnique(
    features.map((feature) => feature.id),
    'feature',
  );

  assertUnique(
    [...parts, ...install].map((part) => part.name),
    'part',
  );

  assertUnique(
    features.flatMap((feature) =>
      feature.history.projections.map((projection) => projection.table),
    ),
    'projection',
  );

  const live: PartDeclaration<ServerPartValues, 'live_features'> = {
    name: 'live_features',
    needs: [],
    needsIfEnabled: parts.map((part) => part.name),
    start: (reader) => {
      const findPart = reader.find;

      const contributions = parts.flatMap((part) => {
        const contribution = findPart(part.name);

        return contribution === null ? [] : [contribution];
      });

      return Promise.resolve(collectLiveFeatures(contributions));
    },
  };

  return {
    definitions: features,
    parts,
    install,
    beforeTriggers: install.filter((part) => part.beforeTriggers).map((part) => part.name),
    live,
    beforeActions: features.flatMap((feature) =>
      feature.history.afterVault === true ? [] : feature.history.projections,
    ),
    afterVault: features.flatMap((feature) =>
      feature.history.afterVault === true ? feature.history.projections : [],
    ),
    collectBeforeLog: (enabled: readonly FeatureID[]) => {
      const entries = features.filter((feature) => enabled.includes(feature.id));

      return {
        textSources: entries.flatMap((feature) => feature.early.textSource ?? []),
        toolGroups: entries.flatMap((feature) => feature.early.toolGroup ?? []),
        bodyFieldReaders: entries.flatMap((feature) => feature.early.bodyFieldReader ?? []),
      };
    },
    collectTopics: (enabled: readonly FeatureID[]) =>
      features.flatMap((feature) =>
        enabled.includes(feature.id) && feature.topics !== null ? [feature.topics] : [],
      ),
    readExtraArmed: async (tx: Transaction<unknown>) => {
      const armed: ArmedDefinition[] = [];

      for (const feature of features) {
        if (feature.history.readExtraArmed !== undefined) {
          const extra = await feature.history.readExtraArmed(tx);

          armed.push(...extra);
        }
      }

      return armed;
    },
  };
}

function assertUnique(names: readonly string[], kind: string): void {
  const seen = new Set<string>();

  for (const name of names) {
    invariant(!seen.has(name), `duplicate ${kind} ${name}`);

    seen.add(name);
  }
}

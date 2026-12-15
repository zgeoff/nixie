import type { FeatureProcedures } from '@heynixie/api';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import invariant from 'tiny-invariant';
import { mergeConnectors } from '../action/merge-connectors';
import type { FeatureContribution, FeatureTools, LiveFeatures } from '../types';

export function collectLiveFeatures(contributions: readonly FeatureContribution[]): LiveFeatures {
  const procedures: FeatureProcedures = {};
  let makeReadOffAt: LiveFeatures['makeReadOffAt'] = null;
  let phone: LiveFeatures['phone'] = null;

  for (const contribution of contributions) {
    for (const name of Object.keys(contribution.procedures ?? {})) {
      invariant(!Object.hasOwn(procedures, name), `two features supply the ${name} procedures`);
    }

    Object.assign(procedures, contribution.procedures);

    if (contribution.makeReadOffAt !== undefined) {
      invariant(
        makeReadOffAt === null,
        'two features decide when the conversation schedule was off',
      );

      makeReadOffAt = contribution.makeReadOffAt;
    }

    if (contribution.phone !== undefined) {
      invariant(phone === null, 'two features supply the phone');

      phone = contribution.phone;
    }
  }

  return {
    canSetReminder: makeReadOffAt !== null,
    buildTools: (relatedMemory) => contributions.flatMap((item) => buildTools(item, relatedMemory)),
    connectors: mergeConnectors(...contributions.flatMap((item) => item.connectors ?? [])),
    sources: contributions.flatMap((item) => item.sources ?? []),
    procedures,
    makeReadOffAt,
    phone,
  };
}

function buildTools(
  contribution: FeatureContribution,
  relatedMemory: RelatedMemoryLookup,
): FeatureTools[] {
  const tools = contribution.buildTools?.(relatedMemory);

  if (tools === undefined) {
    return [];
  }

  for (const tool of [...(tools.conversationOnly ?? []), ...tools.availableToTasks]) {
    invariant(
      tool.execution !== 'queued' || contribution.connectors?.has(tool.name) === true,
      `the queued tool ${tool.name} needs a connector from its feature`,
    );
  }

  return [tools];
}

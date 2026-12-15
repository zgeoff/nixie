import { featureIDs } from '@heynixie/contract';
import { buildDeploymentConfigSchema } from '../deployment/deployment-config-schema';
import { buildActionsPart } from '../part/build-actions-part';
import {
  channelsPartDeclarations,
  pushSendPartDeclarations,
} from '../part/channels-part-declarations';
import { checkPartDependencies } from '../part/check-part-dependencies';
import { devicesPartDeclarations } from '../part/devices-part-declarations';
import { frontPartDeclarations } from '../part/front-part-declarations';
import { memoryPartDeclarations } from '../part/memory-part-declarations';
import { PartPlanError } from '../part/part-plan-error';
import { planParts } from '../part/plan-parts';
import { restartSweepPartDeclarations } from '../part/restart-sweep-part-declarations';
import type { ServerPartValues } from '../part/server-part-values';
import { toolPartDeclarations, transportPartDeclarations } from '../part/tool-part-declarations';
import { workPartDeclarations } from '../part/work-part-declarations';
import type { AnyPartDeclaration } from '../types';
import { collectContributions } from './collect-contributions';
import { listFeaturesOn } from './list-features-on';
import { runtimeFeatures } from './runtime-features';
import type { ServerAssembly } from './types';

export function buildServerComposition(assembly: ServerAssembly) {
  const features = assembly.features;
  const omitted = listOmittedFeatures(features);

  const absent = omitted.flatMap((feature) => [
    feature.id,
    ...feature.services.map((service) => service.name),
  ]);

  const runtimes = features.filter((feature) => 'part' in feature);

  const declarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
    {
      name: 'contributions',
      needs: ['inputs'],
      uses: [...new Set(runtimes.flatMap((feature) => feature.uses))],
      start: (parts) => {
        const config = parts.get('inputs').options.config;

        return Promise.resolve(
          collectContributions(listFeaturesOn(config), config, features, parts.get),
        );
      },
    },
    ...frontPartDeclarations,
    ...pushSendPartDeclarations,
    ...devicesPartDeclarations,
    ...transportPartDeclarations,
    ...assembly.providers,
    ...runtimes.map((feature) => feature.part),
    ...runtimes.flatMap<AnyPartDeclaration<ServerPartValues>>((feature) => feature.services),
    ...toolPartDeclarations,
    buildActionsPart(runtimes),
    ...restartSweepPartDeclarations,
    ...memoryPartDeclarations,
    ...workPartDeclarations,
    ...channelsPartDeclarations,
  ];

  const installed = featureIDs.filter((id) => !omitted.some((feature) => feature.id === id));
  const planned = planParts(installed, declarations, absent);

  checkPartDependencies(planned.parts, new Set(['inputs', ...planned.leftOut]));

  return { schema: buildDeploymentConfigSchema(assembly), declarations, absent };
}

function listOmittedFeatures(features: ServerAssembly['features']) {
  const seen = new Set<string>();

  for (const feature of features) {
    if (seen.has(feature.id)) {
      throw new PartPlanError(`duplicate feature for ${feature.id}`);
    }

    seen.add(feature.id);
  }

  if (!seen.has('always')) {
    throw new PartPlanError('missing readers for stored proposals');
  }

  const omitted = [];

  for (const feature of runtimeFeatures) {
    const selected = features.find((candidate) => candidate.id === feature.id);

    if (selected === undefined) {
      omitted.push(feature);
    } else if ('history' in selected && selected.history !== feature.history) {
      throw new PartPlanError(`cannot replace stored history for ${feature.id}`);
    }
  }

  return omitted;
}

import { WringerError } from '@wringer/core';
import { z } from 'zod';
import { pickVersionRefusal } from './pick-version-refusal.ts';
import { runProdKubectl } from './run-prod-kubectl.ts';
import type { Env } from './types.ts';

const containersSchema = z.array(z.object({ name: z.string(), image: z.string() }));
const conditionsSchema = z.array(z.object({ type: z.string(), status: z.string() })).default([]);
const labelsSchema = z.object({ 'controller-revision-hash': z.string().optional() });

const podSchema = z.object({
  metadata: z.object({ labels: labelsSchema.optional() }).optional(),
  spec: z.object({ containers: containersSchema }),
  status: z.object({ conditions: conditionsSchema }),
});

const templateSchema = z.object({ spec: z.object({ containers: containersSchema }) });

const statefulSetSchema = z.object({
  metadata: z.object({ generation: z.number().optional() }).optional(),
  spec: z.object({ template: templateSchema }),
  status: z
    .object({
      observedGeneration: z.number().optional(),
      currentRevision: z.string().optional(),
      updateRevision: z.string().optional(),
    })
    .optional(),
});

// The version prod serves, from the image of nixie's pod. NIXIE_PROD_VERSION, when set, names the
// version a deploy just applied.
export async function readProdVersion(env: Env): Promise<{ version: string }> {
  const podText = await runProdKubectl(env, ['get', 'pod', 'nixie-0', '--output', 'json']);

  const statefulSetText = await runProdKubectl(env, [
    'get',
    'statefulset',
    'nixie',
    '--output',
    'json',
  ]);

  const pod = podSchema.parse(JSON.parse(podText));
  const statefulSet = statefulSetSchema.parse(JSON.parse(statefulSetText));
  const expected = env['NIXIE_PROD_VERSION'];

  const picked = pickVersionRefusal({
    podImage: getNixieImage(pod.spec.containers),
    templateImage: getNixieImage(statefulSet.spec.template.spec.containers),
    isReady: pod.status.conditions.some(isReadyCondition),
    expected: expected === '' ? undefined : expected,
  });

  if (picked.kind === 'refused') {
    throw new WringerError('check-failed', { message: picked.message });
  }

  const generation = statefulSet.metadata?.generation;
  const observedGeneration = statefulSet.status?.observedGeneration;
  const currentRevision = statefulSet.status?.currentRevision;
  const updateRevision = statefulSet.status?.updateRevision;
  const podRevision = pod.metadata?.labels?.['controller-revision-hash'];
  const unfinished = `nixie's pod runs ${picked.version}, but the rollout has not finished`;

  if (generation === undefined || observedGeneration !== generation) {
    throw new WringerError('check-failed', {
      message: `${unfinished}: generation ${generation ?? 'unknown'}, observed ${observedGeneration ?? 'unknown'}`,
    });
  }

  if (updateRevision === undefined || updateRevision === '' || currentRevision !== updateRevision) {
    throw new WringerError('check-failed', {
      message: `${unfinished}: StatefulSet revision ${currentRevision ?? 'unknown'}, update revision ${updateRevision ?? 'unknown'}`,
    });
  }

  if (podRevision !== updateRevision) {
    throw new WringerError('check-failed', {
      message: `${unfinished}: pod revision ${podRevision ?? 'unknown'}, update revision ${updateRevision}`,
    });
  }

  return { version: picked.version };
}

function getNixieImage(containers: z.infer<typeof containersSchema>): string {
  return containers.find((container) => container.name === 'nixie')?.image ?? 'no nixie container';
}

function isReadyCondition(condition: z.infer<typeof conditionsSchema>[number]): boolean {
  return condition.type === 'Ready' && condition.status === 'True';
}

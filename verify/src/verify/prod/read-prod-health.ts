import { WringerError } from '@wringer/core';
import { z } from 'zod';
import { collectDownParts } from './collect-down-parts.ts';
import type { DownPart } from './collect-down-parts.ts';
import { pickHealthRefusal } from './pick-health-refusal.ts';
import type { HealthStatus } from './pick-health-refusal.ts';
import { runProdKubectl } from './run-prod-kubectl.ts';
import { startProdKubectl } from './start-prod-kubectl.ts';
import type { Env } from './types.ts';

export interface ProdHealth {
  readonly status: HealthStatus;
  readonly downParts: readonly DownPart[];
}

// How nixie says it is, in the status word it gives anybody, and what is wrong from its log, because
// the network gets no more than the word.
export async function readProdHealth(env: Env): Promise<ProdHealth> {
  const status = await readStatus(env);

  // a log that starts at warn keeps the line of a part that failed, and not of its recovery
  if (status === 'ready') {
    return { status, downParts: [] };
  }

  const logText = await runProdKubectl(env, ['logs', 'nixie-0', '--container', 'nixie']);

  const downParts = collectDownParts(logText);
  const refusal = pickHealthRefusal(status, downParts);

  if (refusal !== null) {
    throw new WringerError('check-failed', { message: refusal });
  }

  return { status, downParts };
}

const readyAnswer = z.object({ status: z.enum(['ready', 'degraded', 'unready']) });

// Through the API server's proxy to nixie's service, so the check needs no address of nixie's own.
const readyPath = '/api/v1/namespaces/nixie/services/http:nixie:http/proxy/health/ready';

// An unready nixie answers 503, and Kubernetes passes nobody to a pod that isn't ready. kubectl fails
// on both, and gives no status word.
async function readStatus(env: Env): Promise<HealthStatus> {
  const ran = await startProdKubectl(env, ['get', '--raw', readyPath]);

  if (ran.exitCode === 0) {
    return readyAnswer.parse(JSON.parse(ran.stdout)).status;
  }

  if (/currently unable to handle|ServiceUnavailable|no endpoints available/u.test(ran.stderr)) {
    return 'unready';
  }

  throw new WringerError('check-failed', {
    message: `kubectl could not read nixie's health: ${ran.stderr.trim()}`,
  });
}

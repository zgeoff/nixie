import { onTestFinished } from 'bun:test';
import { resumeRefusals, taskRaiseHooks } from '@heynixie/api';
import { startTestAPI } from '@heynixie/api/test-utils';
import { createPlanLoginsHolder } from '@heynixie/models';
import { buildStubModelMeter } from '@heynixie/models/test-utils';
import { buildSpendFeatureProcedures } from '../api/build-spend-feature-procedures';
import { makeRaisedLimitHook } from '../api/make-raised-limit-hook';
import { readSpendResumeRefusal } from '../api/read-spend-resume-refusal';
import { spendProjections } from '../projection/spend-projections';
import { spendRecordTopics } from '../record/spend-record-topics';
import type { SpendContext } from '../types';

type StartTestAPI = typeof startTestAPI;

// The API of a nixie whose config has the spendStop section: the spend procedures, the refusal of a
// Resume while the stop stands and the follow-up of a raise are mounted over a stub gateway, with turn
// limits of 3 a day (cap 5) and 4 a month. The lists empty when the test ends.
export async function startTestSpendAPI(...args: Parameters<StartTestAPI>) {
  const [settings, options] = args;
  const spendGateway = buildStubModelMeter();
  const built: { spend: SpendContext | null } = { spend: null };

  const api = await startTestAPI(settings, {
    ...options,
    features: [...(options?.features ?? []), 'spend'],
    projections: [...spendProjections, ...(options?.projections ?? [])],
    recordTopics: [spendRecordTopics, ...(options?.recordTopics ?? [])],
    extend: (base) => {
      const spend: SpendContext = {
        gateway: spendGateway,
        log: base.log,
        clock: base.clock,
        zone: 'UTC',
        limits: { dayTurns: 3, dayTurnCap: 5, monthTurns: 4 },
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        planLogins: createPlanLoginsHolder(),
        display: { currency: 'AUD', readRate: () => Promise.resolve(1.52) },
      };

      built.spend = spend;

      resumeRefusals.set([() => readSpendResumeRefusal(spend)]);
      taskRaiseHooks.set([makeRaisedLimitHook(spend)]);

      onTestFinished(() => {
        resumeRefusals.set([]);
        taskRaiseHooks.set([]);
      });

      const added = options?.extend?.(base);

      return {
        ...added,
        readFeatureProcedures: () => ({
          ...added?.readFeatureProcedures?.(),
          ...buildSpendFeatureProcedures(spend),
        }),
      };
    },
  });

  if (built.spend === null) {
    throw new Error('the test API did not build the spend context');
  }

  return Object.assign(api, { spendGateway, spend: built.spend });
}

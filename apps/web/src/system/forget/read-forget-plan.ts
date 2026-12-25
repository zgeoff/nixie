import { toSettledResult } from '@zgeoff/std';
import { runRead } from '../act/run-read.ts';
import { runWithinLimit } from '../act/run-within-limit.ts';
import type { ActionResult, ReadAct, SubjectRef, WebModule } from '../modules/types.ts';
import type { NixieClient } from '../types.ts';
import { pickForgetCall } from './pick-forget-call.ts';
import type { ForgetPlan } from './types.ts';

const limitMs = 5000;

// Asks every module at once what a forget of the subject takes and leaves. Each question goes to
// nixie, because the page may hold an older answer.
export async function readForgetPlan(
  nixie: NixieClient,
  modules: readonly WebModule[],
  subject: SubjectRef,
  openedPrivateResult: ActionResult = null,
): Promise<ForgetPlan> {
  const read: ReadAct = (name, input) => runRead(nixie, name, input);

  const asked = await Promise.all(
    modules.map(async (module) => {
      const describing = runWithinLimit(
        nixie,
        { operation: module.name, limitMs },
        () => module.describeForget?.(subject, read, openedPrivateResult) ?? Promise.resolve(null),
      );

      return { module, answer: await toSettledResult(describing) };
    }),
  );

  const owner = modules.find((module) => module.subjects?.types.includes(subject.type) === true);

  const described = asked.flatMap((one) =>
    one.answer.status === 'fulfilled' && one.answer.value !== null
      ? [{ module: one.module, description: one.answer.value }]
      : [],
  );

  // Where a module owns the subject, only that one says what to run.
  const given = described
    .filter((one) => owner === undefined || one.module === owner)
    .flatMap((one) => one.description.forget ?? []);

  return {
    lines: described.flatMap((one) => one.description.lines),
    unchecked: asked.flatMap((one) => (one.answer.status === 'rejected' ? [one.module.name] : [])),
    call: pickForgetCall(subject, owner, given),
  };
}

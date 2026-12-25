import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { runRead } from '../act/run-read.ts';
import { runWithinLimit } from '../act/run-within-limit.ts';
import type {
  ForgetCall,
  ForgetDescription,
  ReadAct,
  SubjectRef,
  WebModule,
} from '../modules/types.ts';
import type { NixieClient } from '../types.ts';
import { pickForgetCall } from './pick-forget-call.ts';
import type { ForgetPlan } from './types.ts';

const limitMs = 5000;

type OpenedReads = {
  readonly [Name in OperationName]?: (input: InputOf<Name>) => OutputOf<Name> | null;
};

// Asks every module at once what a forget of the subject takes and leaves. Each question goes to
// nixie, because the page may hold an older answer. Only the private words that you opened of the
// action itself come from the page, because nixie notes each opening.
export async function readForgetPlan(
  nixie: NixieClient,
  modules: readonly WebModule<string>[],
  subject: SubjectRef,
  opened: OutputOf<'kernel.result'> | null = null,
): Promise<ForgetPlan> {
  const openedReads: OpenedReads = {
    'kernel.result': (input) => (input.actionID === subject.id ? opened : null),
  };

  const read: ReadAct = (name, input) => {
    const held = openedReads[name]?.(input) ?? null;

    return held === null ? runRead(nixie, name, input) : Promise.resolve(held);
  };

  const asked = await Promise.all(
    modules.map(async (module) => {
      const describing = runWithinLimit(
        nixie,
        { operation: module.name, limitMs },
        () => module.describeForget?.(subject, read) ?? Promise.resolve(null),
      );

      return { module, answer: await toSettledResult(describing) };
    }),
  );

  const owner = findOwner(modules, subject);

  const described = asked.flatMap((one) =>
    one.answer.status === 'fulfilled' && one.answer.value !== null
      ? [{ module: one.module, description: one.answer.value }]
      : [],
  );

  return {
    lines: described.flatMap((one) => one.description.lines),
    unchecked: asked.flatMap((one) => (one.answer.status === 'rejected' ? [one.module.name] : [])),
    call: pickForgetCall(subject, owner, collectForgets(modules, owner, described)),
  };
}

function findOwner(
  modules: readonly WebModule<string>[],
  subject: SubjectRef | undefined,
): WebModule<string> | undefined {
  return modules.find(
    (module) => subject !== undefined && module.subjects?.types.includes(subject.type) === true,
  );
}

interface Described {
  readonly module: WebModule<string>;
  readonly description: ForgetDescription;
}

// Where a module owns the subject, only that one says what to run, or else the owner of what the
// subject was made with. No module owns an action, so there any module may.
function collectForgets(
  modules: readonly WebModule<string>[],
  owner: WebModule<string> | undefined,
  described: readonly Described[],
): readonly ForgetCall[] {
  if (owner === undefined) {
    return described.flatMap((one) => one.description.forget ?? []);
  }

  const owned = described.find((one) => one.module === owner)?.description;
  const maker = findOwner(modules, owned?.madeWith);
  const made = described.find((one) => one.module === maker)?.description;
  const forget = owned?.forget ?? made?.forget;

  return forget === undefined ? [] : [forget];
}

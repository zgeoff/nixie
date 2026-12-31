import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { pickColumnKind } from '../runs/pick-allowed.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { AskerWait, ThreadsScope } from '../types.ts';
import { readCallingThread } from './read-calling-thread.ts';
import { toLastingCause } from './to-lasting-cause.ts';
import type { Target, TriggerDeps, WaitDraft } from './types.ts';

export interface AskerAction {
  readonly action: Pick<ActionOrigin, 'cause' | 'onlyUses'> & { readonly actor?: { id: string } };
  readonly wait: AskerWait;
}

// A wait that a feature sets for whoever asked it to act, or null when no open thread did. It hears
// by the woken thread's column and the action's limits alone, so a run that may only send mail still
// hears the reply.
export async function readAskerDraft(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'targets'>,
  feature: string,
  asked: AskerAction,
): Promise<WaitDraft | null> {
  const asker = await readCallingThread(tx, asked.action.cause);

  if (asker?.state !== 'open') {
    return null;
  }

  const wait = asked.wait;

  const base = {
    owner: 'asker' as const,
    feature,
    key: wait.key,
    when: { on: `${feature}.${wait.name}`, match: wait.match },
    windowMs: wait.windowMs,
    untilMs: undefined,
  };

  const own = {
    ...base,
    threadID: asker.thread_id,
    grant: {
      kind: pickColumnKind(asker),
      operations: null,
      ceiling: null,
      onlyUses: asked.action.onlyUses,
    },
    cause: toLastingCause(asked.action.cause, asker),
    subjects: [],
    ...(asked.action.actor === undefined ? {} : { setBy: asked.action.actor.id }),
  };

  const resolved = await deps.targets?.resolveTarget(tx.wired, {
    threadID: undefined,
    agentID: undefined,
    callerID: asker.thread_id,
    cause: asked.action.cause,
    actorID: asked.action.actor?.id ?? '',
    isForAsker: true,
  });

  if (resolved?.kind !== 'found') {
    return own;
  }

  return readTargetDraft(tx, deps, { own, asker, target: resolved.target });
}

type OwnDraft = WaitDraft & { readonly threadID: string };

interface Asking {
  readonly own: OwnDraft;
  readonly asker: ThreadRow;
  readonly target: Target;
}

async function readTargetDraft(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'targets'>,
  asking: Asking,
): Promise<WaitDraft> {
  const own = asking.own;
  const asker = asking.asker;
  const target = asking.target;

  if (target.kind === 'inbox') {
    return own;
  }

  if (target.kind === 'agent') {
    const woken =
      target.inboxID === asker.thread_id ? asker : await readThreadRow(tx, target.inboxID);

    return woken === null
      ? own
      : {
          ...own,
          threadID: woken.thread_id,
          target: { id: target.threadID, agentID: target.agentID },
          grant: { ...own.grant, kind: pickColumnKind(woken) },
          cause: woken === asker ? own.cause : SUBJECT_LIST.parse(JSON.parse(woken.cause)),
        };
  }

  invariant(deps.targets !== undefined, 'only a distribution with shared threads names one');

  const thread = { type: deps.targets.threadSubjectType, id: target.threadID };

  return {
    ...own,
    threadID: null,
    target: { id: target.threadID, agentID: null },
    grant: { ...own.grant, onlyUses: [] },
    recentOnlyUses: own.grant.onlyUses,
    cause: [thread],
  };
}

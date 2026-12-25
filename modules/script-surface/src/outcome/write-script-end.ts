import type { WriteTx } from '@heynixie/kernel';
import type { JsonValue } from '@heynixie/script-replay';
import { z } from 'zod';
import { OUTCOME_SUBJECT_TYPE, SCRIPT_KINDS, SCRIPT_SUBJECT_TYPE } from '../constants.ts';
import type { ScriptPorts } from '../operations/types.ts';
import type { StoredScript } from '../state/read-script.ts';
import type { OutcomeAction, ScriptEnd, ScriptsScope } from '../types.ts';
import { collectActions } from './collect-actions.ts';
import { collectOutcomeReferences } from './collect-outcome-references.ts';
import { collectUnheardCalls } from './collect-unheard-calls.ts';
import type { UnheardCall } from './collect-unheard-calls.ts';
import { writeTold } from './write-told.ts';

export type EndParts = Pick<ScriptPorts, 'work' | 'messages' | 'watch'>;

export interface Ending {
  readonly script: StoredScript;
  readonly end: ScriptEnd;

  // The thread that ends it, which hears of the end there. Left out, no thread does.
  readonly heardBy?: string;
}

const jsonObject = z.record(z.string(), z.json());

// Ends a script in one transaction: what came of it, its thread, and the one message to a caller that
// went on.
export async function writeScriptEnd(
  tx: WriteTx<ScriptsScope>,
  parts: EndParts,
  ending: Ending,
): Promise<void> {
  const script = ending.script;
  const end = ending.end;
  const row = script.row;
  const scriptID = row.script_id;
  const starterID = row.starter_id;

  const ended = await readEndWords(tx, scriptID, end);

  const did = [...script.heard, ...(await readUnheardCalls(tx, scriptID, end))];
  const isClaimed = parts.watch.claim({ scriptID, starterID, startedAtMs: row.started_at_ms });
  const isTold = isClaimed || ending.heardBy === starterID;
  const isPrivate = script.heard.some((call) => call.isPrivate);
  const outcome = tx.newSubject(OUTCOME_SUBJECT_TYPE);

  const references = [
    { role: 'copies', target: { type: SCRIPT_SUBJECT_TYPE, id: scriptID } },
    { role: 'copies', target: { type: 'kernel.action', id: row.action_id } },
    ...collectOutcomeReferences(did),
  ];

  const words = {
    ...ended,
    actions: [...collectActions(did)],
    pictures: script.heard.flatMap((call) => (call.picture === undefined ? [] : [call.picture])),
  };

  await tx.append({
    kind: SCRIPT_KINDS.reported,
    subject: outcome,
    references,
    clear: { scriptID, state: end.state, isTold },

    // A forgotten script leaves nothing of what it did.
    ...(script.code === null ? {} : { payload: jsonObject.parse(words) }),
  });

  if (!isTold && script.code !== null) {
    const value = {
      state: end.state,
      isPrivate,
      ...(isPrivate
        ? {
            // nixie words why it stopped a script, so nothing private is in it.
            ...(end.state === 'stopped' ? ended : {}),
            actions: words.actions.map((action) => omitWhy(action)),
            pictures: [],
          }
        : words),
    };

    await writeTold(
      tx.wired,
      {
        deliver: async (wired, threadID) => {
          const deliver = (pictures: typeof value.pictures) =>
            parts.messages.deliver(wired, threadID, 'ended', {
              key: outcome.id,
              value: { ...value, pictures },

              // It repeats the outcome, so a forget of what the outcome came from takes it too.
              copies: [outcome, ...references.map((reference) => reference.target)],
              wake: true,
              givenBy: starterID,
            });

          const delivered = await deliver(value.pictures);

          // A picture that was forgotten since can't go, and the end still has to arrive.
          return delivered.kind === 'no-file' ? deliver([]) : delivered;
        },
        readThread: (wired, threadID) => parts.messages.readThread(wired, threadID),
      },
      starterID,
    );
  }

  await (end.state === 'stopped'
    ? parts.work.stop(tx.wired, scriptID, { leave: 'ended' })
    : parts.work.finish(tx.wired, scriptID, { leave: 'ended' }));

  tx.afterCommit(() => {
    parts.watch.setPhase(scriptID, null);
    parts.watch.removeStop(scriptID);
    parts.watch.settle(scriptID);
  });
}

// A script that is stopped may leave calls that still wait or run.
async function readEndWords(
  tx: WriteTx<ScriptsScope>,
  scriptID: string,
  end: ScriptEnd,
): Promise<{ readonly result: JsonValue } | { readonly why: string }> {
  if (end.state === 'returned') {
    return { result: end.result };
  }

  if (end.state === 'threw') {
    return { why: end.why };
  }

  const counts = await tx.readOpenActionCounts(SCRIPT_SUBJECT_TYPE);

  const count = counts.get(scriptID) ?? 0;
  const open = `. ${String(count)} of its calls had not ended: an open question closes, and what was going out may still arrive`;

  const hasActed = await readHasActed(tx, scriptID);

  const mayHaveActed = end.isUnsure === true && (count > 0 || hasActed);

  const check = mayHaveActed
    ? '. Part of this may have happened. Check before you do it again'
    : '';

  return { why: `${end.why}${count === 0 ? '' : open}${check}` };
}

const MAY_HAVE_ACTED: ReadonlySet<string> = new Set(['done', 'sent', 'failed']);

// An action that a rule or the user refused never happened.
async function readHasActed(tx: WriteTx<ScriptsScope>, scriptID: string): Promise<boolean> {
  const ended = await tx.readEndedActions({ type: SCRIPT_SUBJECT_TYPE, id: scriptID });

  return ended.some((action) => MAY_HAVE_ACTED.has(action.state));
}

// A script that ends by itself has heard from every call. One that is stopped may have missed an action
// that ended since its last replay.
async function readUnheardCalls(
  tx: WriteTx<ScriptsScope>,
  scriptID: string,
  end: ScriptEnd,
): Promise<readonly UnheardCall[]> {
  if (end.state !== 'stopped') {
    return [];
  }

  // Also those whose answer was forgotten since, which the script heard all the same.
  const heard = await tx.db
    .selectFrom('scripts_heard')
    .select('action_id')
    .where('script_id', '=', scriptID)
    .execute();

  const ended = await tx.readEndedActions({ type: SCRIPT_SUBJECT_TYPE, id: scriptID });

  const unheard = collectUnheardCalls(
    ended,
    new Set(heard.flatMap((call) => (call.action_id === null ? [] : [call.action_id]))),
  );

  const kept: UnheardCall[] = [];

  // No later forget would reach an outcome that quotes what is forgotten by now.
  for (const call of unheard) {
    const isForgotten = await tx.readIsErased({ type: 'kernel.action', id: call.actionID });

    if (!isForgotten) {
      kept.push(call);
    }
  }

  return kept;
}

function omitWhy(action: OutcomeAction): OutcomeAction {
  return { operation: action.operation, became: action.became, times: action.times };
}

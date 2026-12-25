import type {
  CodingPlan,
  Excluded,
  PlannedEvent,
  PlannedSession,
  Refusal,
  V1Binding,
  V1CodingSource,
} from '../types.ts';
import { collectBindingEvents } from './collect-binding-events.ts';
import type { BindingFacts } from './collect-binding-events.ts';
import { collectCopySequences } from './collect-copy-sequences.ts';
import { pickBindingWords } from './pick-binding-words.ts';
import { V1_PAYLOADS } from './v1-payloads.ts';

const FORGOTTEN =
  'a coding session whose words v1 no longer holds, because you forgot it or its keys are gone';

// Joins v1's coding tasks into sessions. A session comes in once, however many tasks worked with it
// one after the other, and stays followed when its newest task still works with it.
export function collectCodingPlan(source: V1CodingSource): CodingPlan {
  const refusals: Refusal[] = [];
  const sessions: PlannedSession[] = [];

  const imported = new Set<string>();
  const forgotten = new Set<string>();

  let importedBindings = 0;
  let forgottenBindings = 0;

  const facts = source.bindings.flatMap((binding) => {
    const found = pickBindingFacts(source, binding);

    if (found === null) {
      refusals.push({
        code: 'coding-record-missing',
        detail: `v1's coding task ${binding.taskID} has no record of the session it works with. Restore the v1 data from a backup taken by v1, and import again.`,
      });

      return [];
    }

    return [found];
  });

  const byThread = Map.groupBy(facts, (one) => toSessionKey(one.binding));

  for (const [key, members] of byThread) {
    const ordered = members.toSorted((left, right) => left.bound.sequence - right.bound.sequence);

    const parts = ordered.map((one, index) =>
      collectBindingEvents({ ...one, isRepeat: index > 0 }),
    );

    const [first, ...others] = parts.flatMap((part) => part.events);
    const open = parts.filter((part) => part.isOpen).length;
    const newest = ordered.at(-1)?.binding;

    if (first === undefined || newest === undefined) {
      continue;
    }

    const isOpen = parts.at(-1)?.isOpen === true;

    if (open > (isOpen ? 1 : 0)) {
      refusals.push({
        code: 'coding-session-twice',
        detail: `v1's coding task ${newest.taskID} and an older one both work with one session. Stop the older one in v1, stop v1, and import again.`,
      });

      continue;
    }

    if (!isOpen && !hasWords(ordered, [first, ...others])) {
      forgotten.add(key);

      forgottenBindings += ordered.length;
      continue;
    }

    imported.add(key);

    importedBindings += ordered.length;

    const taskIDs = new Set(ordered.map((one) => one.binding.taskID));

    const shortID = source.names.find((name) => toSessionKey(name) === key)?.shortID ?? null;

    sessions.push({
      adapter: newest.adapter,
      externalID: newest.sessionID,
      shortID,
      isOpen,
      events: [first, ...others],
      sequences: collectCopySequences(source.records, { taskIDs, shortID }),
    });
  }

  const importedNames = source.names.filter((name) => imported.has(toSessionKey(name))).length;
  const forgottenNames = source.names.filter((name) => forgotten.has(toSessionKey(name))).length;

  const excluded: readonly Excluded[] = [
    { table: 'coding_sessions', rows: forgottenBindings, reason: FORGOTTEN },
    { table: 'coding_session_ids', rows: forgottenNames, reason: FORGOTTEN },
    {
      table: 'coding_session_ids',
      rows: source.names.length - importedNames - forgottenNames,
      reason: 'the short ID of a session that v1 only listed, and never started or joined',
    },
    {
      table: 'coding_start_cursors',
      rows: source.startCursorCount,
      reason: 'the place in the trail that a start took, which only a repeat of that start reads',
    },
  ];

  return {
    sessions,
    refusals,
    imported: { bindings: importedBindings, names: importedNames },
    excluded: excluded.filter((entry) => entry.rows > 0),
  };
}

function pickBindingFacts(
  source: V1CodingSource,
  binding: V1Binding,
): Omit<BindingFacts, 'isRepeat'> | null {
  const records = source.records.filter((record) => record.thread === binding.taskID);
  const bound = records.find((record) => record.kind === 'coding.session_bound');

  if (bound === undefined) {
    return null;
  }

  return {
    binding,
    bound,
    records,
    words: pickBindingWords(binding, records, V1_PAYLOADS.bound.parse(bound.payload).actionID),
    cursor: source.cursors.get(binding.adapter) ?? binding.fromCursor,
  };
}

function toSessionKey(session: Pick<V1Binding, 'adapter' | 'sessionID'>): string {
  return JSON.stringify([session.adapter, session.sessionID]);
}

// Whether v1 still holds any word of the session.
function hasWords(
  facts: readonly Pick<BindingFacts, 'words'>[],
  events: readonly PlannedEvent[],
): boolean {
  const isNamed = facts.some(
    (one) => one.words.name !== null || one.words.brief !== null || one.words.start !== null,
  );

  return (
    isNamed ||
    events.some((event) => event.type === 'event' && typeof event.payload['text'] === 'string')
  );
}

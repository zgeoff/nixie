import type { PayloadOpened } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { pickEventWords } from '../../state/pick-event-words.ts';
import type { TaskChangeRow } from '../../types.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { parseSealedPlaces } from '../state/parse-sealed-places.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';

type Change = Pick<TaskChangeRow, 'seq' | 'definition_event_id' | 'before_definition'>;

export function collectGrantHistory(
  changes: readonly Change[],
  payloads: ReadonlyMap<string, PayloadOpened>,
  pickOperations: (definition: TaskDefinition) => readonly string[],
) {
  return changes.map((change) => {
    invariant(change.before_definition !== null, 'a change keeps the previous definition');

    const sealed = pickEventWords(payloads.get(change.definition_event_id), parseSealedPlaces);
    const operations = pickOperations(parseDefinition(change.before_definition));

    return [change.seq, { operations, places: sealed?.places ?? [] }] as const;
  });
}

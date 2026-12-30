import type { SystemCaller } from '@heynixie/rules';
import type { Actors } from '../start/types.ts';

// The callers that are no agent, by the name a rule's system field gives each.
export function buildSystemCallers(actors: Actors): readonly SystemCaller[] {
  return [
    { name: 'host', actorID: actors.host.id, words: "a command typed on nixie's own machine" },
    { name: 'sign-in', actorID: actors['sign-in'].id, words: 'sign-in' },
    { name: 'screen', actorID: actors.screen.id, words: 'a wall screen' },
    { name: 'reader', actorID: actors.reader.id, words: 'the reader' },
  ];
}

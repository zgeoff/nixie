import { LOOP_KINDS } from '../constants.ts';
import { pickWords } from './pick-words.ts';
import type { Opened, SentDefinitions } from './types.ts';

// The prompt and tools that an opening keeps, or null when it would not open.
export function pickDefinitions(opened: Opened | undefined): SentDefinitions | null {
  const kept = pickWords(LOOP_KINDS.opened, opened);

  return kept === null
    ? null
    : {
        system: kept.system,
        tools: kept.tools,
        ...(kept.versions === undefined ? {} : { versions: kept.versions }),
        ...(kept.persona === undefined ? {} : { persona: kept.persona }),
      };
}

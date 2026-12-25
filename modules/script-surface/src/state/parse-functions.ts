import { toFunctionPath } from '@heynixie/script-replay';
import type { ScriptFunction } from '@heynixie/script-replay';
import { storedFunctions } from './stored-functions.ts';

// What a script finds on nixie, from its row. One that keeps an operation's name alone was written when
// that name gave the function's place.
export function parseFunctions(text: string): readonly ScriptFunction[] {
  return storedFunctions.parse(JSON.parse(text)).map((stored) => {
    if (typeof stored !== 'string') {
      return stored;
    }

    const path = toFunctionPath(stored);

    return { operation: stored, area: path.area, name: path.name };
  });
}

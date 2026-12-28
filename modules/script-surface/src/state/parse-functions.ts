import type { ScriptFunction } from '@heynixie/script-replay';
import { storedFunctions } from './stored-functions.ts';

export function parseFunctions(text: string): readonly ScriptFunction[] {
  return storedFunctions.parse(JSON.parse(text));
}

import type { ReadTx } from '@heynixie/kernel';
import { readSpeech } from '../state/read-speech.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

export async function readSpeechImpact(tx: ReadTx<CallsScope>, parts: CallParts) {
  const account = await readSpeech(tx, parts);

  return { ...CALL_IMPACTS.changes, uses: account?.uses ?? [] };
}

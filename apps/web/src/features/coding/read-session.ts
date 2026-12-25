import type { InputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import { readCodingRefusal } from './read-coding-refusal.ts';
import type { OpenSession } from './types.ts';

// A session with one page of its history, or null for one that nixie doesn't know, such as one you
// forgot. A failed read keeps the last answer on the page, and this answer replaces it.
export async function readSession(
  nixie: NixieClient,
  input: InputOf<'coding.open'>,
): Promise<OpenSession | null> {
  try {
    return await runRead(nixie, 'coding.open', input);
  } catch (error) {
    if (readCodingRefusal(error) === 'unknown-session') {
      return null;
    }

    throw error;
  }
}

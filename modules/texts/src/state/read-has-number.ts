import type { ReadTx } from '@heynixie/kernel';
import type { TextsScope } from '../types.ts';
import { readNumber } from './read-number.ts';

export async function readHasNumber(tx: ReadTx<TextsScope>): Promise<boolean> {
  const number = await readNumber(tx);

  return number !== null;
}

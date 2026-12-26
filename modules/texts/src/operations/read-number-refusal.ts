import { refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { readHasNumber } from '../state/read-has-number.ts';
import type { TextsScope } from '../types.ts';

// Why nothing about texts can be done now, or undefined while a number is connected.
export async function readNumberRefusal(tx: ReadTx<TextsScope>) {
  const hasNumber = await readHasNumber(tx);

  return hasNumber ? undefined : refuse({ kind: 'no-number' as const });
}

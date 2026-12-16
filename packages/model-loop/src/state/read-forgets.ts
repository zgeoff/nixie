import type { Ref, WriteTx } from '@heynixie/core';

export interface Forget {
  readonly seq: number;
  readonly subject: Ref;
}

// Every forget so far, oldest first.
export function readForgets(tx: WriteTx): readonly Forget[] {
  return tx
    .all('SELECT seq, subject_type, subject_id FROM loop_forgets ORDER BY seq')
    .map((row) => {
      const seq = row['seq'];
      const type = row['subject_type'];
      const id = row['subject_id'];

      if (typeof seq !== 'number' || typeof type !== 'string' || typeof id !== 'string') {
        throw new TypeError('loop_forgets holds a row of an unexpected shape');
      }

      return { seq, subject: { type, id } };
    });
}

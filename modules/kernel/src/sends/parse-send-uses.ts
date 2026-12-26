import { z } from 'zod';
import type { SubjectRef } from '../core-tier/types.ts';
import type { SendRow } from './types.ts';

const USES = z.array(z.object({ type: z.string(), id: z.string() }));

// The subjects the send's action said it uses, so each question about the send carries them too.
export function parseSendUses(row: Pick<SendRow, 'uses'>): readonly SubjectRef[] {
  return row.uses === null ? [] : USES.parse(JSON.parse(row.uses));
}

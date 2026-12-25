import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { PLACE_SUBJECT_TYPE } from '../constants.ts';

const place = z.string();
const placeID = field.id(PLACE_SUBJECT_TYPE);

export const placeRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unreadable'), place }),
  z.object({ kind: z.literal('public-suffix'), place }),
  z.object({ kind: z.literal('yours'), place }),
  z.object({ kind: z.literal('blocked'), placeID }),
  z.object({ kind: z.literal('not-blocked') }),
  z.object({ kind: z.literal('missing') }),
  z.object({ kind: z.literal('twice'), place }),
  z.object({ kind: z.literal('not-listed'), place }),
  z.object({ kind: z.literal('already'), placeID }),
  z.object({ kind: z.literal('assistant-acting') }),
]);

export type PlaceRefusal = z.output<typeof placeRefusal>;

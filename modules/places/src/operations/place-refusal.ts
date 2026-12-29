import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { PLACE_SUBJECT_TYPE } from '../constants.ts';

const place = z.string();
const placeID = field.id(PLACE_SUBJECT_TYPE);

export const placeRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unreadable'), place }),
  z.object({ kind: z.literal('public-suffix'), place }),
  z.object({ kind: z.literal('yours'), place }),
  z.object({ kind: z.literal('blocked'), placeID, place: place.exactOptional() }),
  z.object({ kind: z.literal('not-blocked') }),
  z.object({ kind: z.literal('missing') }),
  z.object({ kind: z.literal('twice'), place }),
]);

export type PlaceRefusal = z.output<typeof placeRefusal>;

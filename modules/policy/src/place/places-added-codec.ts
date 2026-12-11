import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { placeAddedByValues, placeLevels } from './types';

// A site or mail domain holds its domain, its subdomain flag and its name here. An address, phone
// or handle place holds only its kind: the key and the name sit in the record's erasable fields.
export const placesAddedCodec = defineRecordCodec(
  'places.added',
  z.object({
    placeID: z.string(),
    shortID: z.string(),
    kind: z.enum(['site', 'mail_domain', 'address', 'phone', 'handle']),

    // an older release's level, which the upgrade turns into a mark and a place rule
    trust: z.enum(placeLevels).exactOptional(),

    // none is an entry with no mark
    mark: z.enum(['known', 'self', 'none']).exactOptional(),
    addedBy: z.enum(placeAddedByValues),
    domain: z.string().exactOptional(),
    subdomains: z.boolean().exactOptional(),
    name: z.string().nullable().exactOptional(),
  }),
);

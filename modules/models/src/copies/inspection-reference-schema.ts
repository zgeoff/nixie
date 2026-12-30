import { z } from 'zod';
import { REQUEST_INSPECTION_SCHEMA } from './request-inspection-schema.ts';

export const INSPECTION_REFERENCE_SCHEMA = REQUEST_INSPECTION_SCHEMA.omit({ body: true }).extend({
  actorID: z.string(),
  messageID: z.string().optional(),
});

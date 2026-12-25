import { field } from '@heynixie/kernel';
import { z } from 'zod';

// The labels of an item, by where it came from. Those of one from other sources reach the assistant
// marked as text from outside nixie.
export const OWN_LABELS = {
  provenance: z.literal('owner'),
  gist: z.string(),
  topic: z.string(),
};

export const OUTSIDE_LABELS = {
  provenance: z.literal('untrusted'),
  gist: field.outsideText(),
  topic: field.outsideText(),
};

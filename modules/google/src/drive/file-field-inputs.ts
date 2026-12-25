import { z } from 'zod';

// The fields that a new file and a change share.
export const FILE_FIELD_INPUTS = {
  name: z.string().min(1).max(255),
  text: z.string().max(1_000_000),
};

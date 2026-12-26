import { z } from 'zod';

// Refuses a session that nixie doesn't know, or that has ended where the operation needs a live one.
export const unknownSessionRefusal = {
  refusal: z.object({ kind: z.literal('not-found') }),
  describeRefusal: () => 'No signed-in device has that session ID.',
};

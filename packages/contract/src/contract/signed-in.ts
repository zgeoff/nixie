import { oc } from '@orpc/contract';
import { z } from 'zod';

export const signedIn = oc.errors({
  UNAUTHORIZED: { message: 'The token is missing or wrong' },
});

// Every procedure that calls an operation answers the operation's refusals the same way.
export const called = signedIn.errors({
  HELD: {
    message: 'A rule holds this call until the owner approves it',
    data: z.object({ holdID: z.string(), reason: z.string() }),
  },
  DENIED: { message: 'A rule denies this call', data: z.object({ reason: z.string() }) },
  INVALID: { message: 'The input was refused', data: z.object({ issue: z.string() }) },
  STOPPED: { message: 'nixie is stopping or not started' },
});

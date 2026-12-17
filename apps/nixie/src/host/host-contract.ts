import { oc } from '@orpc/contract';
import { z } from 'zod';

// What the operator may ask the running host for over its socket. None of it is served on the
// network.
export const hostContract = {
  // A code that enrols one device, whether or not another device is signed in.
  issueCode: oc.input(z.object({})).output(z.object({ code: z.string(), expiresAtMs: z.int() })),
};

import { createPollingLoop } from './create-polling-loop.ts';

// The distribution turns the loop on with pollingLoop.create().
export const pollingLoop = { create: createPollingLoop };

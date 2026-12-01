import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

const hashOrNull = z.string().nullable();

// A tool of an outside source changed, was dropped or came back, which applies at once. The note
// sits in the inbox of the conversation and of each task that holds the tool, which read it at
// their next step and wake on nothing. A null new hash is a drop, and a null old hash a return.
export const toolChangedCodec = defineRecordCodec(
  'tool_changed',
  z.object({
    tool: z.string(),
    fromHash: z.string().nullable(),
    toHash: z.string().nullable(),

    // a return of a tool whose wider form waits for your accept: the form that waits
    pendingHash: z.exactOptional(hashOrNull),
  }),
);

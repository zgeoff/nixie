import { z } from 'zod';

const codingNoteSchema = z.strictObject({
  label: z.enum(['progress', 'blocked', 'decision']),
  text: z.string().min(1),
});

const receivedSchema = z.strictObject({ kind: z.string(), text: z.string() });

// a session as the coding service has it, with each text that nixie sent it, oldest first
const codingSessionSchema = z.strictObject({
  name: z.string(),
  state: z.string(),
  machine: z.string(),
  prompt: z.string(),
  received: z.array(receivedSchema),
});

// The routes that say what the stand-in for the coding service does, and read what reached it.
export const codingControlRoutes = {
  updateCodingService: {
    path: '/control/update-coding-service',
    input: z.strictObject({
      // whether the service takes nixie's key from now on
      key: z.enum(['taken', 'refused']).optional(),

      // does what the next start asks, and never answers it, so the start stays out
      holdStart: z.boolean().optional(),
    }),
    output: z.strictObject({ url: z.string() }),
  },
  updateCodingSession: {
    path: '/control/update-coding-session',
    input: z
      .strictObject({
        // the newest session with this name
        name: z.string().min(1),

        // puts a session there first, which nixie didn't start
        add: z.boolean().optional(),
        permissionMenu: z.boolean().optional(),
        state: z.enum(['running', 'waiting', 'idle', 'ended', 'gone']).optional(),

        // what it waits for an answer to, and the last thing it said, as its state changes
        question: z.string().min(1).optional(),
        reply: z.string().min(1).optional(),
        note: codingNoteSchema.optional(),

        // its answer to the newest message that reached it
        answer: z.string().min(1).optional(),
      })
      .refine(
        (change) =>
          change.state !== undefined ||
          (change.question === undefined && change.reply === undefined),
        'give state beside question or reply',
      )
      .refine(
        (change) => change.permissionMenu !== true || change.add === true,
        'give add beside permission-menu',
      ),
    output: z.strictObject({ sessions: z.array(codingSessionSchema) }),
  },
  codingSessions: {
    path: '/control/coding-sessions',
    input: z.strictObject({}),
    output: z.strictObject({ sessions: z.array(codingSessionSchema) }),
  },
} as const;

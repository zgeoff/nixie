import { z } from 'zod';

const state = z.enum(['running', 'waiting', 'idle', 'ended', 'gone']);

const turn = z.object({
  user: z.string(),
  assistant: z.string(),
  tools: z.array(z.string()),
});

const trailBase = z.object({ key: z.string(), sessionID: z.string(), atMs: z.number() });
const messageAnswer = { messageRef: z.string(), text: z.string() };

const trailEvent = z.discriminatedUnion('kind', [
  trailBase.extend({
    kind: z.literal('note'),
    label: z.enum(['progress', 'blocked', 'decision']),
    text: z.string(),
  }),
  trailBase.extend({ kind: z.literal('answered'), ...messageAnswer }),
  trailBase.extend({ kind: z.literal('unanswered'), ...messageAnswer }),
  trailBase.extend({ kind: z.literal('touched') }),
]);

const repo = z.object({ url: z.string(), ref: z.string() });

const brief = z.object({
  name: z.string(),
  prompt: z.string(),
  repo,
  target: z.string(),
  agent: z.string().nullable(),
  model: z.string().nullable(),
});

const readOptions = z.object({ prompt: z.boolean(), turns: z.int() });

const reachable = z.object({
  sessionID: z.string(),
  target: z.string(),
  name: z.string(),
  folder: z.string(),
  state,
});

const inputs = {
  start: z.object({ brief, key: z.string() }),
  read: z.object({ sessionID: z.string(), options: readOptions }),
  list: z.object({ targets: z.array(z.string()) }),
  steer: z.object({ sessionID: z.string(), text: z.string() }),
  message: z.object({ sessionID: z.string(), text: z.string(), key: z.string() }),
  stop: z.object({ sessionID: z.string() }),
  readEvents: z.object({ cursor: z.string(), waitMs: z.number() }),
};

const values = {
  readCursor: z.string(),
  start: z.object({ sessionID: z.string(), state }),
  read: z.object({
    target: z.string(),
    name: z.string(),
    state,
    question: z.string().nullable(),
    lastReply: z.string().nullable(),
    prompt: z.string().nullable(),
    turns: z.array(turn).nullable(),
  }),
  list: z.array(reachable),
  steer: z.null(),
  message: z.object({ messageRef: z.string() }),
  stop: z.null(),
  readEvents: z.object({ cursor: z.string(), events: z.array(trailEvent) }),
};

// How the stand-in service and its client in another process write each call, as JSON.
export const standInWire = { inputs, values };

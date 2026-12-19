import type { JsonObject } from '@heynixie/kernel';
import { parseTrigger } from '@heynixie/timers';
import type { Trigger } from '@heynixie/timers';
import { z } from 'zod';
import type { Parsed } from '../types.ts';

const hop = z.int().nonnegative();
const id = z.string().min(1);
const nameList = z.array(z.string());
const subject = z.object({ type: z.string().min(1), id });
const limit = z.number().nonnegative().nullable();
const limits = z.object({ turns: limit, dollars: limit });
const runEndState = z.enum(['done', 'failed', 'interrupted', 'stopped']);
const meter = z.enum(['turns', 'dollars', 'unpriced']);
const armedKey = id.nullable();
const armedDue = z.number().nullable();
const armedZone = z.string().nullable();

// A key and its due time are both set, or both null.
const armed = z
  .object({ key: armedKey, dueAtMs: armedDue, zone: armedZone })
  .refine((value) => (value.key === null) === (value.dueAtMs === null), {
    error: 'set both key and dueAtMs, or neither',
  });

const trigger = z.custom<Trigger>((value) => parseTrigger(value).kind === 'valid');
const starterThread = z.string().nullable();
const ended = z.object({ state: runEndState, reportHop: hop.optional() });
const slot = { slotMs: z.number(), missedCount: z.int().nonnegative(), armed };
const optionalLimits = limits.optional();
const fired = z.object({ ...slot, taskID: id, limits: optionalLimits });

const skipReason = z.enum([
  'too-late',
  'catch-up-off',
  'window-closed',
  'not-a-slot',
  'still-running',
  'task-held',
]);

const messageState = z.enum(['sent', 'held', 'next-run']);
const deliveredState = z.enum(['sent', 'next-run']);

export const taskModelSchema = z.object({
  provider: id,
  model: id,
  effort: id.optional(),
});

const taskMemory = z.enum(['none', 'read']);
const jobContext = z.enum(['fresh', 'continuing']);

const started = z.object({
  nameDigest: id,
  briefDigest: id,
  tools: nameList,
  reach: nameList,
  hop: hop.optional(),
  starterThread,
  limits,
  model: taskModelSchema.optional(),
  memory: taskMemory.optional(),
});

const scheduled = z.object({
  taskID: id,
  nameDigest: id,
  briefDigest: id,
  tools: nameList,
  reach: nameList,
  trigger,
  starterThread,
  limits,
  afterMs: z.number(),
  armed,
  context: jobContext.optional(),
});

const skipped = z.object({ ...slot, reason: skipReason });
const waited = z.object({ slotMs: z.number(), armed });
const messaged = z.object({ from: id, to: id, hop, state: messageState, wakes: z.boolean() });
const delivered = z.object({ key: id, sender: id, source: subject, state: deliveredState });

const metered = z.object({
  runID: id,
  turns: z.int().nonnegative(),
  dollars: z.number().nonnegative(),
});

const taskOnly = z.object({ taskID: id });
const jobOfRun = id.nullable();
const runOpened = z.object({ taskID: id, jobID: jobOfRun });
const replied = z.object({ key: id, final: z.boolean() });

const taskEventSchema = z.discriminatedUnion('kind', [
  buildEventSchema('tasks.started', started),
  buildEventSchema('tasks.run-opened', runOpened),
  buildEventSchema('tasks.replied', replied),
  buildEventSchema('tasks.ended', ended),
  buildEventSchema('tasks.rested', ended),
  buildEventSchema('tasks.forgotten', z.object({ taskID: id, bootID: id })),
  buildEventSchema('tasks.forget-ready', taskOnly),
  buildEventSchema('tasks.forget-settled', taskOnly),
  buildBareEventSchema('tasks.cleaned'),
  buildBareEventSchema('tasks.cleanup-due'),
  buildEventSchema('tasks.scheduled', scheduled),
  buildEventSchema('tasks.fired', fired),
  buildEventSchema('tasks.skipped', skipped),
  buildEventSchema('tasks.waited', waited),
  buildEventSchema('tasks.rearmed', z.object({ armed })),
  buildBareEventSchema('tasks.unscheduled'),
  buildEventSchema('tasks.messaged', messaged),
  buildEventSchema('tasks.delivered', delivered),
  buildEventSchema('tasks.limited', z.object({ hop })),
  buildEventSchema('tasks.read', z.object({ runEventID: id, messageID: id })),
  buildEventSchema('tasks.metered', metered),
  buildEventSchema('tasks.limit-reached', z.object({ runID: id, meter })),
  buildEventSchema('tasks.limits-raised', z.object({ runID: id, limits })),
]);

export type TaskEvent = z.infer<typeof taskEventSchema>;

// Checks one event's kind and clear fields against the public event shapes. The projection applies
// only what passes, and an importer can check what it builds before appending it.
export function parseTaskEvent(kind: string, clear: JsonObject): Parsed<TaskEvent> {
  const parsed = taskEventSchema.safeParse({ kind, clear });

  if (parsed.success) {
    return { kind: 'valid', input: parsed.data };
  }

  const [issue] = parsed.error.issues;
  const field = issue?.path.slice(1).join('.') ?? '';

  if (issue?.path[0] === 'kind') {
    return { kind: 'invalid', issue: `${kind} is not a tasks event` };
  }

  return { kind: 'invalid', issue: `${kind} needs a valid ${field === '' ? 'clear' : field}` };
}

function buildEventSchema<const Kind extends string, Clear extends z.ZodType>(
  kind: Kind,
  clear: Clear,
) {
  return z.object({ kind: z.literal(kind), clear });
}

function buildBareEventSchema<const Kind extends string>(kind: Kind) {
  return z.object({ kind: z.literal(kind) });
}

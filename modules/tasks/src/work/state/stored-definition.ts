import { z } from 'zod';

const text = z.string();
const flag = z.boolean();
const count = z.number();
const source = z.enum(['nixie', 'server', 'trigger']);

// Whether a report wakes the conversation, waits for its next turn, or stays with the task.
export const reportMode = z.enum(['wake', 'next-turn', 'none']);
export const storedActions = z.array(z.object({ name: text, source }));
export const storedMeters = z.object({ turns: count.nullable(), dollars: count.nullable() });
const storedUseLimit = z.object({ type: text, in: z.array(text) });

// All that a task was given and told beside its words and its places, as its events and its row keep it.
export const storedDefinition = z.object({
  // null for all that a task may hold.
  actions: storedActions.nullable(),
  context: z.object({ persona: flag, memory: flag }),

  // Each null meter takes the user's default as a run opens.
  limits: storedMeters,
  report: reportMode,

  // The name of a task model, or null for the usual one.
  model: text.nullable(),

  // The skills it may use, by name.
  skills: z.array(text),
  accounts: z.array(z.object({ type: text, id: text })),
  ownNotes: flag,

  // What whoever gave the task its tools was held to.
  onlyUses: z.array(storedUseLimit),

  // The trigger that starts it, or null. What it asks of the trigger is sealed with the brief.
  startsOn: text.nullable(),
});

export type TaskDefinition = z.infer<typeof storedDefinition>;

export interface WholeDefinition extends TaskDefinition {
  // Where its tools may send, each in the one form that rules compare. Only the sealed part of an event
  // keeps them.
  places: string[];
}

export type ReportMode = z.infer<typeof reportMode>;

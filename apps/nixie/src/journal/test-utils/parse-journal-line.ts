import { z } from 'zod';

const actionRowSchema = z.object({
  action_id: z.string(),
  operation: z.string(),
  state: z.string(),
  tool_use_id: z.string().nullable(),
  journal_count: z.number().nullable(),
});

const readRowSchema = z.object({ action_id: z.string(), subject_type: z.string() });

const sendRowSchema = z.object({
  send_id: z.string(),
  action_id: z.string(),
  state: z.string(),
  next_attempt_at_ms: z.number().nullable(),
});

const questionRowSchema = z.object({
  question_id: z.string(),
  action_id: z.string(),
  reason: z.string(),
  state: z.string(),
  expires_at_ms: z.number().nullable(),
  expiry_source: z.string().nullable(),
  description_version: z.string().nullable(),
});

const rowsSchema = z.object({
  actions: z.array(actionRowSchema),
  reads: z.array(readRowSchema),
  sends: z.array(sendRowSchema),
  questions: z.array(questionRowSchema),
});

const resultSchema = z.looseObject({ kind: z.string(), actionID: z.string().optional() });

const journalLineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('result'), result: resultSchema }),
  z.object({ kind: z.literal('prepared'), noteID: z.string() }),
  z.object({
    kind: z.literal('notice'),
    actionID: z.string(),
    result: z.string(),
    outcome: z.string().nullable(),
  }),
  z.object({ kind: z.literal('rows'), rows: rowsSchema }),
]);

export type JournalLine = z.infer<typeof journalLineSchema>;

// Parses one line the journal child printed: a result, a prepare, a late notice or the kernel's rows.
export function parseJournalLine(text: string): JournalLine {
  const json: unknown = JSON.parse(text);

  return journalLineSchema.parse(json);
}

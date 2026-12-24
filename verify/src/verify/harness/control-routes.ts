import { z } from 'zod';

const toolInputSchema = z.record(z.string(), z.json());
const skillNamesSchema = z.array(z.string().min(1)).min(1);

const listedTaskSchema = z.strictObject({
  taskID: z.string(),
  name: z.string(),
  state: z.string(),

  // the kind of each event about the task or on its threads, oldest first
  records: z.array(z.string()),
});

const startedTaskSchema = z.strictObject({
  name: z.string().min(1),
  brief: z.string().min(1),
  reply: z.string().min(1),

  // a memory the task saves in its first turn, before its reply
  memory: z.string().min(1).optional(),

  // 'none' leaves the user's persona out of what the task reads
  persona: z.enum(['default', 'none']).optional(),

  // what starts the task each time, such as a schedule; absent, the task starts now
  when: toolInputSchema.optional(),
});

const writtenNotesSchema = z.strictObject({
  title: z.string().min(1),
  body: z.string().min(1),

  // the second note is private, and links to the first
  privateTitle: z.string().min(1),
  privateBody: z.string().min(1),
});

// 100 years, which keeps the due time a date that JavaScript can write
const maxReminderMinutes = 52_560_000;
const actionProposalSchema = z.strictObject({ proposalID: z.string(), tool: z.string() });
const deviceSchema = z.strictObject({ name: z.string() });

// The harness's control routes, which the verify CLI's actions and checks call through the http
// driver. Each side parses the other's JSON against the one schema here.
export const controlRoutes = {
  health: {
    method: 'GET',
    path: '/control/health',
    input: z.strictObject({}),
    output: z.strictObject({ isNixieRunning: z.boolean() }),
  },
  addReply: {
    method: 'POST',
    path: '/control/add-reply',
    input: z.strictObject({
      text: z.string().min(1),

      // a memory the model saves with the memory tool before its reply
      memory: z.string().min(1).optional(),

      // a reminder the model sets with the reminder tool before its reply, due that many minutes
      // after the call on nixie's clock
      reminder: z
        .strictObject({
          text: z.string().min(1),
          inMinutes: z.number().positive().max(maxReminderMinutes),
        })
        .optional(),

      // a mandate that the model proposes with the mandate tool before its reply: one allow rule for
      // the memory tool that remembers a fact, held by a condition with its note
      ruleCondition: z
        .strictObject({ title: z.string().min(1), cel: z.string().min(1), note: z.string().min(1) })
        .optional(),

      // a task the model creates with the task tool before its reply, and the task's first reply
      task: startedTaskSchema.optional(),

      // the model reads each of these skills with the skill read tool before its reply
      skillRead: z.strictObject({ names: skillNamesSchema }).optional(),

      // a program the model runs with the code tool before its reply; with `send`, it then sends the
      // first file the program wrote
      codeRun: z
        .strictObject({
          language: z.enum(['python', 'javascript', 'typescript', 'bash']),
          program: z.string().min(1),
          send: z.boolean().optional(),
        })
        .optional(),

      // 2 notes the model writes with the notebook tool before its reply, and the link between them
      notebook: writtenNotesSchema.optional(),

      // the ID of a note that the model retires, or asks to forget, before its reply
      retireNote: z.string().min(1).optional(),
      forgetNote: z.string().min(1).optional(),
    }),
    output: z.strictObject({ replies: z.int().positive() }),
  },
  advanceClock: {
    method: 'POST',
    path: '/control/advance-clock',
    input: z.strictObject({ minutes: z.int().min(1).max(1440) }),
    output: z.strictObject({ minutes: z.int().positive() }),
  },
  advanceToTask: {
    method: 'POST',
    path: '/control/advance-to-task',
    input: z.strictObject({ name: z.string().min(1) }),
    output: z.strictObject({ dueAt: z.string().nullable() }),
  },
  updateSandboxHost: {
    method: 'POST',
    path: '/control/update-sandbox-host',
    input: z.strictObject({ state: z.enum(['on', 'off']) }),
    output: z.strictObject({ state: z.enum(['on', 'off']) }),
  },
  modelReceived: {
    method: 'POST',
    path: '/control/model-received',
    input: z.strictObject({ text: z.string().min(1) }),
    output: z.strictObject({ requests: z.int().nonnegative() }),
  },
  tasks: {
    method: 'GET',
    path: '/control/tasks',
    input: z.strictObject({}),
    output: z.strictObject({ tasks: z.array(listedTaskSchema) }),
  },
  actionProposals: {
    method: 'GET',
    path: '/control/action-proposals',
    input: z.strictObject({}),
    output: z.strictObject({ proposals: z.array(actionProposalSchema) }),
  },
  modelInput: {
    method: 'GET',
    path: '/control/model-input',
    input: z.strictObject({}),

    // the last message of the newest request, and the system prompt of that request
    output: z.strictObject({ text: z.string(), system: z.string() }),
  },
  devices: {
    method: 'GET',
    path: '/control/devices',
    input: z.strictObject({}),
    output: z.strictObject({ devices: z.array(deviceSchema) }),
  },
} as const;

export interface ControlRoute<Input extends z.ZodType, Output extends z.ZodType> {
  // a GET route reads, so a doctor check, which runs read-only, may call it; it takes no body
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly input: Input;
  readonly output: Output;
}

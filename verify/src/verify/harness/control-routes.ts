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

const recordingQuestionSchema = z.strictObject({
  question: z.string().min(1),
  fileID: z.string().min(1).optional(),
  from: z.string().min(1).optional(),
  to: z.string().min(1).optional(),
});

const startedTaskSchema = z.strictObject({
  name: z.string().min(1),
  brief: z.string().min(1),
  reply: z.string().min(1),

  // a memory the task saves in its first turn, before its reply
  memory: z.string().min(1).optional(),

  // a question the task asks about a recording in its first turn, before its reply
  askRecording: recordingQuestionSchema.optional(),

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

const heardQuestionSchema = z.strictObject({
  model: z.string(),
  prompt: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  bytes: z.int().nonnegative(),
});

const deviceSchema = z.strictObject({ name: z.string() });
const modelSchema = z.enum(['real', 'scripted']);

// The routes of the program that runs nixie for a check, on this machine or in a preview. The verify
// CLI sends each one a POST. Each side parses the other's JSON against the one schema here.
const codeFileSchema = z.strictObject({ path: z.string(), file: z.string() });
const forgottenMessage = z.strictObject({ messageID: z.string().min(1) });
const forgottenCall = z.strictObject({ actionID: z.string().min(1) });
const forgottenSchema = z.union([forgottenMessage, forgottenCall]);

export const controlRoutes = {
  health: {
    path: '/control/health',
    input: z.strictObject({}),
    output: z.strictObject({
      isNixieRunning: z.boolean(),

      // what nixie was built from: a commit ID, `worktree`, or null when the build can't tell
      commit: z.string().nullable(),
      model: modelSchema,
    }),
  },
  resetData: {
    path: '/control/reset-data',

    // absent, the model is the one the target starts with
    input: z.strictObject({ model: modelSchema.optional() }),
    output: z.strictObject({ model: modelSchema }),
  },
  logs: {
    path: '/control/logs',

    // the lines after a count of them, in the log of one start of the program
    input: z.strictObject({ start: z.string(), after: z.int().nonnegative() }),
    output: z.strictObject({
      start: z.string(),
      after: z.int().nonnegative(),
      lines: z.array(z.string()),
    }),
  },
  query: {
    path: '/control/query',

    // what the database's own client reads on its input, and what it printed
    input: z.strictObject({ script: z.string().min(1) }),
    output: z.strictObject({ exitCode: z.int(), stdout: z.string(), stderr: z.string() }),
  },
  addReply: {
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

          // files that nixie holds, which the program reads at each path
          files: z.array(codeFileSchema).optional(),
          send: z.boolean().optional(),
        })
        .optional(),

      // a question the model asks about a recording before its reply; absent, the ID is that of the
      // last file the model was shown
      askRecording: recordingQuestionSchema.optional(),

      // 2 notes the model writes with the notebook tool before its reply, and the link between them
      notebook: writtenNotesSchema.optional(),

      // the ID of a note that the model retires, or asks to forget, before its reply
      retireNote: z.string().min(1).optional(),
      forgetNote: z.string().min(1).optional(),

      // the ID of a message, or of a tool call, that the model asks to forget before its reply
      forget: forgottenSchema.optional(),

      // what the model writes before its first tool call, in the same answer as the call
      sayFirst: z.string().min(1).optional(),

      // how long the model keeps its reply open once it has sent the words
      holdSeconds: z.int().min(1).max(120).optional(),
    }),
    output: z.strictObject({ replies: z.int().positive() }),
  },
  advanceClock: {
    path: '/control/advance-clock',
    input: z.strictObject({ minutes: z.int().min(1).max(1440) }),
    output: z.strictObject({ minutes: z.int().positive() }),
  },
  advanceToTask: {
    path: '/control/advance-to-task',
    input: z.strictObject({ name: z.string().min(1) }),
    output: z.strictObject({ dueAt: z.string().nullable() }),
  },
  updateSandboxHost: {
    path: '/control/update-sandbox-host',
    input: z.strictObject({ state: z.enum(['on', 'off']) }),
    output: z.strictObject({ state: z.enum(['on', 'off']) }),
  },
  updatePlanSignIn: {
    path: '/control/update-plan-sign-in',
    input: z.strictObject({ state: z.enum(['approved', 'ended']) }),
    output: z.strictObject({ state: z.enum(['approved', 'ended']) }),
  },
  answerRecording: {
    path: '/control/answer-recording',
    input: z.strictObject({ text: z.string().min(1) }),
    output: z.strictObject({ text: z.string() }),
  },
  listenerReceived: {
    path: '/control/listener-received',
    input: z.strictObject({}),

    // each question that reached the stand-in for the listener, oldest first
    output: z.strictObject({
      questions: z.array(heardQuestionSchema),
    }),
  },
  modelReceived: {
    path: '/control/model-received',
    input: z.strictObject({ text: z.string().min(1) }),
    output: z.strictObject({ requests: z.int().nonnegative() }),
  },
  tasks: {
    path: '/control/tasks',
    input: z.strictObject({}),
    output: z.strictObject({ tasks: z.array(listedTaskSchema) }),
  },
  actionProposals: {
    path: '/control/action-proposals',
    input: z.strictObject({}),
    output: z.strictObject({ proposals: z.array(actionProposalSchema) }),
  },
  modelInput: {
    path: '/control/model-input',
    input: z.strictObject({}),

    // the last message of the newest request, and the system prompt of that request
    output: z.strictObject({ text: z.string(), system: z.string() }),
  },
  devices: {
    path: '/control/devices',
    input: z.strictObject({}),
    output: z.strictObject({ devices: z.array(deviceSchema) }),
  },
} as const;

export interface ControlRoute<Input extends z.ZodType, Output extends z.ZodType> {
  readonly path: string;
  readonly input: Input;
  readonly output: Output;
}

import { z } from 'zod';

const toolInputSchema = z.record(z.string(), z.json());
const toolCallSchema = z.strictObject({ name: z.string().min(1), input: toolInputSchema });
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

  // a task that stays open after its report, and the only tools it may use
  ongoing: z.boolean().optional(),
  actions: z.array(z.string().min(1)).min(1).optional(),
});

const effectsSchema = z.array(z.string().min(1)).min(1);

const writtenRuleSchema = z.strictObject({
  name: z.string().min(1),
  ruling: z.enum(['allow', 'ask', 'deny']),
  effects: effectsSchema,
});

const toolCallsSchema = z.strictObject({ calls: z.array(toolCallSchema).min(1) });

const proposedPlaceSchema = z.strictObject({
  place: z.string().min(1),
  level: z.enum(['known', 'blocked']),
  name: z.string().min(1).optional(),
  why: z.string().min(1),
});

const writtenNotesSchema = z.strictObject({
  title: z.string().min(1),
  body: z.string().min(1),

  // the second note is private, and links to the first
  privateTitle: z.string().min(1),
  privateBody: z.string().min(1),
});

const failedSetSchema = z.strictObject({ set: z.int(), failure: z.string() });

// a backup in storage, as the job's own list tells of it
const storedBackupSchema = z.strictObject({
  repository: z.enum(['data', 'keys']),
  snapshotID: z.string(),
  time: z.string(),
  set: z.int(),
  why: z.string(),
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
const toolServerStateSchema = z.enum(['on', 'off', 'changed']);
const sentTextSchema = z.strictObject({ to: z.string(), body: z.string() });

// The routes of the program that runs nixie for a check, on this machine or in a preview. The verify
// CLI sends each one a POST. Each side parses the other's JSON against the one schema here.
const codeFileSchema = z.strictObject({ path: z.string(), file: z.string() });
const forgottenMessage = z.strictObject({ messageID: z.string().min(1) });
const forgottenCall = z.strictObject({ actionID: z.string().min(1) });
const forgottenSchema = z.union([forgottenMessage, forgottenCall]);

// part is left out for the persona
const promptAppendSchema = z.strictObject({
  prompt: z.string().min(1),
  part: z.string().min(1).optional(),
  text: z.string().min(1),
  reason: z.string().min(1),
});

const toolName = z.string().min(1);
const toolInput = z.record(z.string(), z.json());
const toolUseSchema = z.strictObject({ name: toolName, input: toolInput });

const reminderTimeSchema = z.strictObject({
  // one time, that many minutes after the call on nixie's clock
  inMinutes: z.number().positive().max(maxReminderMinutes).optional(),

  // a repeat, as the reminder tool takes it
  schedule: toolInputSchema.optional(),
});

const webFetchSchema = z.strictObject({
  url: z.string().min(1).optional(),
  linkID: z.string().min(1).optional(),
  lastPage: z.boolean().optional(),
  find: z.string().min(1).optional(),
  part: z.int().positive().optional(),
});

const drawSteps = {
  edit: z.string().min(1).optional(),
  pinAs: z.string().min(1).optional(),
  profile: z.string().min(1).optional(),
};

const drawnSchema = z.strictObject({ prompt: z.string().min(1), ...drawSteps });
const importedSchema = z.strictObject({ file: z.string().min(1), ...drawSteps });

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

      // how long the model keeps its reply open once it has sent the words
      holdSeconds: z.int().min(1).max(300).optional(),

      // what the small model answers when nixie asks what the turn is doing
      workingLine: z.string().min(1).optional(),

      // the open task whose turn this answers; absent, any turn takes it
      as: z.string().min(1).optional(),

      // the calls the model makes before its reply, in order
      calls: z.array(toolCallSchema).optional(),

      // a memory the model saves with the memory tool before its reply
      memory: z.string().min(1).optional(),

      // a reminder the model sets before its reply, at one time or on a schedule
      reminder: reminderTimeSchema
        .extend({ name: z.string().min(1), note: z.string().min(1) })
        .refine(
          (reminder) => (reminder.inMinutes === undefined) !== (reminder.schedule === undefined),
          'give inMinutes or schedule, and not both',
        )
        .optional(),

      // a reminder the model changes before its reply; what is left out stays
      editReminder: reminderTimeSchema
        .extend({
          reminderID: z.string().min(1),
          name: z.string().min(1).optional(),
          note: z.string().min(1).optional(),
        })
        .refine(
          (edit) => edit.inMinutes === undefined || edit.schedule === undefined,
          'give inMinutes or schedule, and not both',
        )
        .optional(),

      // the ID of a repeat whose next time the model skips before its reply
      skipReminder: z.string().min(1).optional(),

      // a repeat whose next time the model moves before its reply, to that many minutes after the
      // call on nixie's clock
      snoozeReminder: z
        .strictObject({
          reminderID: z.string().min(1),
          inMinutes: z.number().positive().max(maxReminderMinutes),
        })
        .optional(),

      // a mandate that the model proposes with the mandate tool before its reply: one allow rule for
      // the memory tool that remembers a fact, held by a condition with its note
      ruleCondition: z
        .strictObject({ title: z.string().min(1), cel: z.string().min(1), note: z.string().min(1) })
        .optional(),

      // a lasting rule that the model proposes with the rule tool before its reply
      ruleWrite: writtenRuleSchema.optional(),

      // the places the model proposes with the places tool before its reply
      placeProposal: z.array(proposedPlaceSchema).min(1).optional(),

      // a task the model creates with the task tool before its reply, and the task's first reply
      task: startedTaskSchema.optional(),

      // the model reads each of these skills with the skill read tool before its reply
      skillRead: z.strictObject({ names: skillNamesSchema }).optional(),

      // the model asks for a backup, then reads how the backups are, before its reply
      backup: z.boolean().optional(),

      // a new skill that the model writes, a passage of a skill that it reads and then replaces, and
      // the name of a skill that it retires, each before its reply
      skillWrite: z
        .strictObject({
          name: z.string().min(1),
          description: z.string().min(1),
          text: z.string().min(1),
        })
        .optional(),
      skillEdit: z
        .strictObject({ name: z.string().min(1), find: z.string().min(1), replace: z.string() })
        .optional(),
      skillRetire: z.string().min(1).optional(),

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

      // a tool of a connected server that the model finds and calls before its reply
      serverTool: z
        .strictObject({
          server: z.string().min(1),
          tool: z.string().min(1),
          input: toolInputSchema.optional(),
        })
        .optional(),

      // a search the model makes with the web search tool before its reply
      webSearch: z.strictObject({ query: z.string().min(1) }).optional(),

      // the pages the model then fetches, in order; lastPage names the page of the fetch before
      webFetches: z.array(webFetchSchema).min(1).optional(),

      // a question the model asks about a recording before its reply; absent, the ID is that of the
      // last file the model was shown
      askRecording: recordingQuestionSchema.optional(),

      // a picture the model draws, or brings in from a file, before its reply; it then edits, names and
      // pins it as asked, with the default profile unless the script names one
      draw: z.union([drawnSchema, importedSchema]).optional(),

      // 2 notes the model writes with the notebook tool before its reply, and the link between them
      notebook: writtenNotesSchema.optional(),

      // the tools the model calls in order, each with its whole input, before its reply
      toolCalls: toolCallsSchema.optional(),

      // the ID of a note that the model retires, or asks to forget, before its reply
      retireNote: z.string().min(1).optional(),
      forgetNote: z.string().min(1).optional(),

      // words that the model proposes to add to the end of one part of a prompt before its reply
      promptAppend: promptAppendSchema.optional(),

      // the ID of a message, or of a tool call, that the model asks to forget before its reply
      forget: forgottenSchema.optional(),

      // what the model writes before its first tool call, in the same answer as the call
      sayFirst: z.string().min(1).optional(),

      // calls of any tools, in order, before the reply. The text $message in an input stands for the ID
      // of the user's newest message.
      toolUses: z.array(toolUseSchema).min(1).optional(),

      // a moment the model keeps before its reply, from that many of the newest messages
      keepMoment: z
        .strictObject({ title: z.string().min(1), messages: z.int().min(1).max(50).default(1) })
        .optional(),

      // the ID of a moment that the model reads, and what it then adds as its reflection
      reflectMoment: z
        .strictObject({ moment: z.string().min(1), text: z.string().min(1) })
        .optional(),
    }),
    output: z.strictObject({ replies: z.int().positive() }),
  },
  sendUpload: {
    path: '/control/send-upload',

    // a file the user sends with a message, as its bytes in base64
    input: z.strictObject({
      name: z.string().min(1),
      mediaType: z.string().min(1),
      bytes: z.base64(),
      text: z.string().min(1),
    }),
    output: z.strictObject({ file: z.string() }),
  },
  advanceClock: {
    path: '/control/advance-clock',

    // with `off`, nixie is off while the clock moves, and serves again when the answer comes
    input: z.strictObject({ minutes: z.int().min(1).max(1440), off: z.boolean().optional() }),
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
  shipBackup: {
    path: '/control/ship-backup',

    // absent, storage works; broken storage refuses the job
    input: z.strictObject({ storage: z.enum(['works', 'broken']).optional() }),

    // the number of each copy that reached storage, and of each that didn't
    output: z.strictObject({ published: z.array(z.int()), failed: z.array(failedSetSchema) }),
  },
  backups: {
    path: '/control/backups',
    input: z.strictObject({}),
    output: z.strictObject({ backups: z.array(storedBackupSchema) }),
  },
  restoreBackup: {
    path: '/control/restore-backup',

    // setStoreAside restores with the backup's own keys, as a backup newer than the store needs
    input: z.strictObject({
      snapshot: z.string().min(1),
      setStoreAside: z.boolean().optional(),
    }),
    output: z.strictObject({ restored: z.string() }),
  },
  updateDisk: {
    path: '/control/update-disk',
    input: z.strictObject({ state: z.enum(['full', 'real']) }),
    output: z.strictObject({ state: z.enum(['full', 'real']) }),
  },
  toolServer: {
    path: '/control/tool-server',

    // absent, the state stays as it is
    input: z.strictObject({ state: toolServerStateSchema.optional() }),
    output: z.strictObject({ url: z.string(), state: toolServerStateSchema }),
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
  deliverText: {
    path: '/control/deliver-text',
    input: z.strictObject({ from: z.string().min(1), body: z.string().min(1) }),
    output: z.strictObject({ from: z.string(), body: z.string() }),
  },
  textProvider: {
    path: '/control/text-provider',
    input: z.strictObject({}),

    // what to connect the stand-in's number with, and each text that nixie sent there, oldest first
    output: z.strictObject({
      number: z.string(),
      accountID: z.string(),
      keyID: z.string(),
      keySecret: z.string(),
      sent: z.array(sentTextSchema),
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

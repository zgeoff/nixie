import { z } from 'zod';
import { codingControlRoutes } from './coding-control-routes.ts';
import { standInAccounts } from './constants.ts';
import { conversationControlRoutes } from './conversation-control-routes.ts';
import { mailControlRoutes } from './mail-control-routes.ts';
import { recordingControlRoutes, recordingQuestionSchema } from './recording-control-routes.ts';

const toolInputSchema = z.record(z.string(), z.json());
const skillNamesSchema = z.array(z.string().min(1)).min(1);

// a value in a call's input that an earlier result holds, such as an ID that nixie chose: the field
// of the newest item that matches `where`, in the results of the tool `from`
export const earlierResultSchema = z.strictObject({
  from: z.string().min(1),
  where: toolInputSchema.optional(),
  field: z.string().min(1),
});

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

  // a question the task asks about a recording in its first turn, before its reply
  askRecording: recordingQuestionSchema.optional(),

  // 'none' leaves the user's persona out of what the task reads
  persona: z.enum(['default', 'none']).optional(),

  // what starts the task each time, such as a schedule; absent, the task starts now
  when: toolInputSchema.optional(),

  // a task that stays open after its report, and the only tools it may use
  ongoing: z.boolean().optional(),
  actions: z.array(z.string().min(1)).optional(),
});

const effectsSchema = z.array(z.string().min(1)).min(1);

const writtenRuleSchema = z.strictObject({
  name: z.string().min(1),
  ruling: z.enum(['allow', 'ask', 'deny']),
  effects: effectsSchema,
});

const proposedPlaceSchema = z.strictObject({
  place: z.string().min(1),
  level: z.enum(['known', 'blocked']),
  why: z.string().min(1),
});

const toolCallSchema = z.strictObject({ name: z.string().min(1), input: toolInputSchema });
const toolCallsSchema = z.strictObject({ calls: z.array(toolCallSchema).min(1) });

const writtenNotesSchema = z.strictObject({
  title: z.string().min(1),
  body: z.string().min(1),

  // the second note is private, and links to the first
  privateTitle: z.string().min(1),
  privateBody: z.string().min(1),
});

const failedSetSchema = z.strictObject({ set: z.int(), failure: z.string() });

// a snapshot in storage, as the job's own list tells of it. The job didn't make one with nulls
const storedBackupSchema = z.strictObject({
  repository: z.enum(['data', 'key']),
  snapshotID: z.string(),
  time: z.string(),
  set: z.int().nullable(),
  why: z.string().nullable(),
  publish: z.int().nullable(),
});

// 100 years, which keeps the due time a date that JavaScript can write
const maxReminderMinutes = 52_560_000;
const actionProposalSchema = z.strictObject({ proposalID: z.string(), tool: z.string() });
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

const computerStepSchema = z.strictObject({
  use: z.string().min(1),
  input: toolInputSchema.optional(),
  control: z.string().min(1).optional(),
});

const drawSteps = {
  edit: z.string().min(1).optional(),
  pinAs: z.string().min(1).optional(),
  profile: z.string().min(1).optional(),
};

const drawnSchema = z.strictObject({ prompt: z.string().min(1), ...drawSteps });
const importedSchema = z.strictObject({ file: z.string().min(1), ...drawSteps });

const webFetchSchema = z.strictObject({
  url: z.string().min(1).optional(),
  linkID: z.string().min(1).optional(),
  lastPage: z.boolean().optional(),
  find: z.string().min(1).optional(),
  part: z.int().positive().optional(),
});

// part is left out for the persona
const promptAppendSchema = z.strictObject({
  prompt: z.string().min(1),
  part: z.string().min(1).optional(),
  text: z.string().min(1),
  reason: z.string().min(1),
});

const createdEventSchema = z.strictObject({
  title: z.string().min(1),

  // each a time with its offset, or a date for a whole day
  start: z.string().min(1),
  end: z.string().min(1),
  guests: z.array(z.string().min(1)).min(1).optional(),
});

const sentMailSchema = z.strictObject({
  account: z.string(),
  to: z.array(z.string()),
  subject: z.string(),
  text: z.string(),
  hasHTML: z.boolean(),
  isReply: z.boolean(),
});

const eventEmailSchema = z.strictObject({ to: z.string(), about: z.string() });

const writtenEventSchema = z.strictObject({
  account: z.string(),
  title: z.string(),
  start: z.string(),
  end: z.string(),
  status: z.string(),
  guests: z.array(z.string()),

  // the mails that Google sent about the event
  emails: z.array(eventEmailSchema),
});

const driveFileSchema = z.strictObject({
  account: z.string(),
  name: z.string(),
  mimeType: z.string(),
  text: z.string(),
  isInTrash: z.boolean(),
});

// what the speech service was told in one session of a call
const speechSessionSchema = z.strictObject({
  voice: z.string(),
  tools: z.array(z.string()),
  told: z.array(z.string()),
  results: z.array(z.string()),
});

const reminderTimeSchema = z.strictObject({
  // one time, that many minutes after the call on nixie's clock
  inMinutes: z.number().positive().max(maxReminderMinutes).optional(),

  // a repeat, as the reminder tool takes it
  schedule: toolInputSchema.optional(),
});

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

      // the open task whose turn this answers; absent, any turn takes it
      as: z.string().min(1).optional(),

      // how long the model keeps its reply open in real time, once it has sent the words
      holdSeconds: z.int().min(1).max(300).optional(),

      // what the small model answers when nixie asks what the turn is doing
      workingLine: z.string().min(1).optional(),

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

      // the one contact the model proposes to know before its reply
      contactProposal: z
        .strictObject({ place: z.string().min(1), name: z.string().min(1).optional() })
        .optional(),

      // the place on the list that the model blocks, and the ID of the one it takes off, before its
      // reply
      blockPlace: z.string().min(1).optional(),
      removePlace: z.string().min(1).optional(),

      // a task the model creates with the task tool before its reply, and the task's first reply
      task: startedTaskSchema.optional(),

      // the model reads each of these skills with the skill read tool before its reply
      skillRead: z.strictObject({ names: skillNamesSchema }).optional(),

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

      // the model asks for a backup, then reads how the backups are, before its reply
      backup: z.boolean().optional(),

      // a program the model runs with the code tool before its reply; with `send`, it then sends the
      // first file the program wrote
      codeRun: z
        .strictObject({
          language: z.enum(['python', 'javascript', 'typescript', 'bash']),
          program: z.string().min(1),

          // files that nixie holds, which the program reads at each path
          files: z.array(codeFileSchema).optional(),

          // names of skills, whose files the program reads under /skills/
          skills: skillNamesSchema.optional(),
          send: z.boolean().optional(),

          // the words under the file it sends
          caption: z.string().min(1).optional(),
        })
        .optional(),

      // a question the model asks about a recording before its reply; absent, the ID is that of the
      // last file the model was shown
      askRecording: recordingQuestionSchema.optional(),

      // the computer tools the model uses one after another before its reply, such as browser_open. A
      // step on a page names the control, and the harness adds the IDs that the computer last showed.
      computer: z.array(computerStepSchema).min(1).optional(),

      // a picture the model draws, or brings in from a file, before its reply; it then edits, names and
      // pins it as asked, with the default profile unless the script names one
      draw: z.union([drawnSchema, importedSchema]).optional(),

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

      // 2 notes the model writes with the notebook tool before its reply, and the link between them
      notebook: writtenNotesSchema.optional(),

      // the tools the model calls in order, each with its whole input, before its reply. The text
      // $message in a list of an input stands for the ID of the user's newest message.
      toolCalls: toolCallsSchema.optional(),

      // the ID of a note that the model retires, or asks to forget, before its reply
      retireNote: z.string().min(1).optional(),
      forgetNote: z.string().min(1).optional(),

      // the ID of a message, or of a tool call, that the model asks to forget before its reply
      forget: forgottenSchema.optional(),

      // what the model writes before its first tool call, in the same answer as the call
      sayFirst: z.string().min(1).optional(),

      // the sender that the model waits for in the connected Google account's mail, as an address or
      // `@domain`
      gmailWatch: z.strictObject({ from: z.string().min(1) }).optional(),

      // the model searches that account's mail, and answers the newest mail it finds with this text
      gmailReply: z
        .strictObject({
          query: z.string().min(1),
          text: z.string().min(1),

          // the same words as HTML
          html: z.string().min(1).optional(),
        })
        .optional(),

      // an event the model puts in that account's calendar, and a file it makes in its Drive
      calendarCreate: createdEventSchema.optional(),
      driveCreate: z
        .strictObject({
          name: z.string().min(1),
          text: z.string().min(1),
          as: z.enum(['google_doc', 'text']).default('text'),
        })
        .optional(),

      // words that the model proposes to add to the end of one part of a prompt before its reply
      promptAppend: promptAppendSchema.optional(),

      // why the model rings you before its reply, and words that it passes to the last call
      callRing: z.string().min(1).optional(),
      callBrief: z.string().min(1).optional(),
    }),
    output: z.strictObject({ replies: z.int().positive() }),
  },
  ...conversationControlRoutes,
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
  toolServer: {
    path: '/control/tool-server',

    // absent, the state stays as it is
    input: z.strictObject({ state: toolServerStateSchema.optional() }),
    output: z.strictObject({ url: z.string(), state: toolServerStateSchema }),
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
  updateDisk: {
    path: '/control/update-disk',
    input: z.strictObject({ state: z.enum(['full', 'real']) }),
    output: z.strictObject({ state: z.enum(['full', 'real']) }),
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
  updatePlanSignIn: {
    path: '/control/update-plan-sign-in',
    input: z.strictObject({ state: z.enum(['approved', 'ended']) }),
    output: z.strictObject({ state: z.enum(['approved', 'ended']) }),
  },
  ...recordingControlRoutes,
  ...codingControlRoutes,
  ...mailControlRoutes,
  deliverGmail: {
    path: '/control/deliver-gmail',
    input: z.strictObject({
      from: z.string().min(1),
      subject: z.string().min(1),
      text: z.string().min(1).default('The note says no more than its subject.'),
      account: z.string().min(1).default(standInAccounts[0].address),
    }),
    output: z.strictObject({ account: z.string() }),
  },
  gmailSent: {
    path: '/control/gmail-sent',
    input: z.strictObject({}),
    output: z.strictObject({ sent: z.array(sentMailSchema) }),
  },
  calendarWritten: {
    path: '/control/calendar-written',
    input: z.strictObject({}),
    output: z.strictObject({ events: z.array(writtenEventSchema) }),
  },
  driveFiles: {
    path: '/control/drive-files',
    input: z.strictObject({}),
    output: z.strictObject({ files: z.array(driveFileSchema) }),
  },
  speak: {
    path: '/control/speak',
    input: z.strictObject({
      text: z.string().min(1),

      // what the speech model answers, or its own short line when left out
      reply: z.string().min(1).optional(),

      // a tool that the speech model uses before it answers
      tool: z.strictObject({ name: z.string().min(1), input: toolInputSchema }).optional(),
    }),
    output: z.strictObject({ text: z.string() }),
  },
  updateSpeechService: {
    path: '/control/update-speech-service',
    input: z.strictObject({ state: z.enum(['on', 'off']) }),
    output: z.strictObject({ state: z.enum(['on', 'off']) }),
  },
  updateModelService: {
    path: '/control/update-model-service',
    input: z.strictObject({ state: z.enum(['on', 'off']) }),
    output: z.strictObject({ state: z.enum(['on', 'off']) }),
  },
  speechSessions: {
    path: '/control/speech-sessions',
    input: z.strictObject({}),
    output: z.strictObject({
      sessions: z.array(speechSessionSchema),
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

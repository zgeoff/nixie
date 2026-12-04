import { oc } from '@orpc/contract';
import { z } from 'zod';
import { actionProposalSchema } from './action-proposal-schema';
import { featureOffErrors } from './feature-off-errors';
import { forgetBackupSchema } from './forget-backup-schema';
import { forgottenItemsSchema } from './forgotten-items-schema';
import { hostBackupsContract } from './host-backups-contract';
import { hostBudgetsContract } from './host-budgets-contract';
import { hostLogContract } from './host-log-contract';
import { hostMandatesContract } from './host-mandates-contract';
import { hostMcpContract } from './host-mcp-contract';
import { hostPasskeyContract } from './host-passkey-contract';
import { hostSessionSchema } from './host-session-schema';
import { pauseStateSchema } from './pause-state-schema';
import { placeEntrySchema } from './place-entry-schema';
import { recoverySchema } from './recovery-schema';
import { ruleConflictSchema } from './rule-conflict-schema';
import { ruleInForceSchema } from './rule-in-force-schema';
import { ruleProposalChangeSchema } from './rule-proposal-change-schema';
import { spendStopStandsError } from './spend-stop-schema';
import { turnInputsContract } from './turn-inputs-contract';

const versionRefSchema = z.object({ itemID: z.string(), version: z.int().positive() });

const versionTargetSchema = z.strictObject({
  itemID: z.string().min(1),
  version: z.int().positive(),
});

const itemTextSchema = z.string().max(6000).regex(/\S/u);
const proposalOriginSchema = z.enum(['owner', 'conversation', 'task']);
const memoryOriginSchema = z.enum([...proposalOriginSchema.options, 'lapse']);
const contentSourceSchema = z.enum(['owner', 'owner_data', 'untrusted']);

const reviewReasonSchema = z.enum([
  'no_quote',
  'quote_not_typed',
  'quote_in_quoted_block',
  'invisible_character',
  'token_missing',
  'checker_not_asserted',
  'checker_unsure',
  'checker_unreachable',
  'forgotten_evidence',
  'ambiguous_target',
  'pinned',

  'other',
  'self_note',
  'from_photo',
  'subject_change',
  'labels',
  'ask_rule',
]);

const proposalSourceSchema = z.object({
  origin: proposalOriginSchema,
  thread: z.string().nullable(),
  proposedAt: z.date(),
});

const pendingProposalSchema = z.object({
  proposalID: z.string(),
  operation: z.enum(['remember', 'retire', 'pin']),
  itemID: z.string(),
  targetVersion: z.int().nullable(),
  isPinned: z.boolean(),
  subject: z.enum(['owner', 'self', 'shared']),
  newSubject: z.enum(['owner', 'self', 'shared']).nullable(),

  kind: z.enum(['fact', 'self']),
  reason: reviewReasonSchema,
  actionHash: z.string(),
  origin: proposalOriginSchema,
  source: contentSourceSchema,
  createdAt: z.date(),
  lapseAt: z.date(),
  sources: z.array(proposalSourceSchema),
  text: z.string(),
  quote: z.string().nullable(),
});

const closeMatchSchema = z.object({ itemID: z.string(), version: z.int(), text: z.string() });

const approvalResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('applied'), itemID: z.string(), version: z.int() }),
  z.object({ status: z.literal('close_match'), item: closeMatchSchema }),
]);

const historyVersionSchema = z.object({
  version: z.int(),
  change: z.enum(['created', 'edited', 'retired', 'restored', 'undone']),
  state: z.enum(['active', 'retired']),
  origin: memoryOriginSchema,
  source: contentSourceSchema,
  recordedAt: z.date(),
  isRemoved: z.boolean(),
  isBridge: z.boolean(),
  status: z.enum(['readable', 'shredded', 'unreadable']),
  text: z.string().nullable(),
});

const itemHistorySchema = z.object({
  itemID: z.string(),
  subject: z.enum(['owner', 'self', 'shared']),

  kind: z.enum(['fact', 'self']),
  state: z.enum(['active', 'retired', 'forgetting', 'forgotten']),
  versions: z.array(historyVersionSchema),
});

const proposalAnswerSchema = z.strictObject({
  proposalID: z.string().min(1),
  actionHash: z.string().min(1),
});

const subjectCountSchema = z.object({
  owner: z.int().nonnegative(),
  shared: z.int().nonnegative(),
  self: z.int().nonnegative(),
});

const memory = oc.errors({
  MEMORY_NOT_STARTED: { message: 'the memory store has not started yet', status: 503 },
  NOT_FOUND: { message: 'nothing has that ID', status: 404 },
  PROPOSAL_HASH: { message: 'the action hash names another proposal', status: 409 },
  PROPOSAL_CLOSED: { message: 'the proposal is answered or lapsed', status: 409 },
  STALE_VERSION: { message: 'the item has moved past that version', status: 409 },
  WRONG_STATE: { message: 'the item is not in a state that change takes', status: 409 },
  PINNED_CORE_FULL: { message: 'the pinned core is full', status: 409 },
  REVISION_TARGET: { message: 'that item cannot take the revision', status: 400 },
  RETIREMENT_EDIT: { message: 'a retirement takes no edited text', status: 400 },
  PIN_EDIT: { message: 'a pin takes no edited text', status: 400 },
  SELF_NOTE_REFUSED: { message: 'a self-note never takes that change', status: 409 },
  TEXT_TOO_LONG: { message: 'the text runs past the limit of its subject', status: 400 },
});

const skillFileSchema = z.object({ path: z.string(), text: z.string() });

const pendingSkillProposalSchema = z.object({
  proposalID: z.string(),
  name: z.string(),
  skillHash: z.string(),

  baseHash: z.string().nullable(),
  files: z.array(skillFileSchema),

  inForce: z
    .object({
      skillHash: z.string(),
      origin: z.enum(['definitions', 'vendored', 'nixie']),
      files: z.array(skillFileSchema),
    })
    .nullable(),

  untypedToken: z.object({ kind: z.string(), raw: z.string() }).nullable(),
  thread: z.string().nullable(),
  provenance: z.object({ runID: z.string(), callID: z.string(), profile: z.string() }),
  createdAt: z.date(),
  lapseAt: z.date(),

  isStale: z.boolean(),
});

const skillAnswerSchema = z.strictObject({
  proposalID: z.string().min(1),
  skillHash: z.string().min(1),
});

const skills = oc.errors({
  NOT_FOUND: { message: 'nothing has that ID', status: 404 },
  PROPOSAL_HASH: { message: 'the skill hash names other files', status: 409 },
  PROPOSAL_CLOSED: { message: 'the proposal is answered or lapsed', status: 409 },
  STALE_BASE: { message: 'the skill in force moved past the proposal', status: 409 },
  SKILL_CHECK: { message: 'the files fail the seed checks', status: 400 },
  WRONG_STATE: { message: 'the skill nixie wrote is no longer in force', status: 409 },
});

const definitionsSkillSchema = z
  .object({ skillHash: z.string(), origin: z.enum(['definitions', 'vendored']) })
  .nullable();

const writtenSkillSchema = z.object({
  approvalID: z.string(),
  proposalID: z.string(),
  name: z.string(),
  skillHash: z.string(),
  base: definitionsSkillSchema,
  definitions: definitionsSkillSchema,
  isConflict: z.boolean(),

  pullRequestURL: z.url().nullable(),
  approvedAt: z.date(),
});

const promptPartFileSchema = z.object({ path: z.string(), text: z.string() });
const promptEntrySchema = z.record(z.string(), z.string());

const pendingPromptProposalSchema = z.object({
  proposalID: z.string(),
  promptID: z.string(),
  proposalHash: z.string(),

  baseHash: z.string().nullable(),
  entry: promptEntrySchema,
  files: z.array(promptPartFileSchema),
  reason: z.string(),

  inForce: z.object({ parts: promptEntrySchema, template: z.string().nullable() }).nullable(),

  thread: z.string().nullable(),
  provenance: z.object({ runID: z.string(), callID: z.string(), profile: z.string() }),
  createdAt: z.date(),
  lapseAt: z.date(),

  isStale: z.boolean(),
});

const promptAnswerSchema = z.strictObject({
  proposalID: z.string().min(1),
  proposalHash: z.string().min(1),
});

const prompts = oc.errors({
  NOT_FOUND: { message: 'nothing has that ID', status: 404 },
  PROPOSAL_HASH: { message: 'the proposal hash names another override', status: 409 },
  PROPOSAL_CLOSED: { message: 'the proposal is answered or lapsed', status: 409 },
  STALE_BASE: { message: 'the override in force moved past the proposal', status: 409 },
  PROMPT_CHECK: { message: 'the override fails the definitions checks', status: 400 },
});

const effectChangeSchema = z.object({
  tool: z.string(),
  remove: z.array(z.string()),
  sentence: z.string(),
});

const pendingRuleProposalSchema = z.object({
  proposalID: z.string(),
  changes: z.array(ruleProposalChangeSchema),
  effectChanges: z.array(effectChangeSchema),
  createdAt: z.date(),
  lapseAt: z.date(),
});

const ruleProposalAnswerSchema = z.strictObject({ proposalID: z.string().min(1) });

const ruleProposalRejectionSchema = ruleProposalAnswerSchema.extend({
  reason: z.string().max(500).regex(/\S/u),
});

const actionRejectionSchema = ruleProposalAnswerSchema.extend({
  reason: z.string().max(500).regex(/\S/u).optional(),
});

const ruleProposalErrors = {
  NOT_FOUND: { message: 'nothing has that ID', status: 404 },
  PROPOSAL_CLOSED: { message: 'the proposal is answered, withdrawn or lapsed', status: 409 },
} as const;

const rules = oc.errors(ruleProposalErrors);

const actions = oc.errors({
  ...ruleProposalErrors,
  CONFLICT: { message: 'the proposal changed since its card showed it', status: 409 },
});

const definitions = oc.errors({
  NOT_FOUND: { message: 'the definition has no conflict with the repo', status: 404 },
  DEFINITIONS_NOT_STARTED: { message: 'nixie has not started its definitions yet', status: 503 },
});

const places = oc.errors({
  NOT_FOUND: { message: 'no place at known has that ID', status: 404 },
  PLACES_NOT_STARTED: { message: 'nixie has not started its places yet', status: 503 },
  INVALID_PLACE: { message: 'the text names no place nixie can hold', status: 400 },
  KEY_REFUSED: { message: 'the place key is refused', status: 409 },
  RAISES_DESTINATION: {
    message: 'another place gives that destination a higher level, so removing this one raises it',
    status: 409,
  },
});

const hostTaskStateSchema = z.enum([
  'ready',
  'running',
  'waiting',
  'paused',
  'stopped',
  'done',
  'failed',
  'closed',
]);

const spendStopErrors = { SPEND_STOP_STANDS: spendStopStandsError };

const taskControl = oc
  .errors({
    TASK_NOT_FOUND: { message: 'no task has that ID', status: 404 },
    TASK_STATE_REFUSED: {
      message: 'the task is in a state that does not take this control',
      status: 409,
    },
    RUNNER_LACKS_CONTROL: {
      message: 'the runner of the task does not take this control',
      status: 409,
    },
  })
  .input(z.strictObject({ taskID: z.string().min(1) }))
  .output(
    z.object({
      taskID: z.string(),
      state: hostTaskStateSchema,
      isPauseRequested: z.boolean(),
    }),
  );

export const hostContract = {
  reset: oc.output(
    z.object({
      resetAt: z.date(),
      lastSequence: z.int().nonnegative(),
      keptSessions: z.int().nonnegative(),
    }),
  ),
  resetConversations: oc.output(
    z.object({
      resetAt: z.date(),
      lastSequence: z.int().nonnegative(),
      removedKeys: z.int().nonnegative(),
      shreddedRecords: z.int().nonnegative(),
      backup: forgetBackupSchema,
    }),
  ),
  nixie: {
    pause: oc.output(z.object({ paused: pauseStateSchema })),
    resume: oc.errors(spendStopErrors).output(z.object({ paused: pauseStateSchema })),
  },
  spend: {
    raise: oc
      .errors({
        FEATURE_OFF: {
          message: featureOffErrors.FEATURE_OFF.message,
          status: featureOffErrors.FEATURE_OFF.status,
        },
      })
      .input(z.strictObject({ turns: z.int().positive() }))
      .output(
        z.object({
          start: z.string(),
          turns: z.number(),
        }),
      ),
  },
  recovery: {
    read: oc.output(z.object({ recovery: recoverySchema })),
  },
  backups: hostBackupsContract,
  log: hostLogContract,
  tasks: {
    pause: taskControl,
    resume: taskControl.errors(spendStopErrors),
    stop: taskControl,
    restart: taskControl,
    close: taskControl.errors({
      CONVERSATION_NEVER_CLOSES: { message: 'the conversation is never closed', status: 409 },
      DEFINITION_TASK_NEVER_CLOSES: {
        message: 'the task of a definition is never closed',
        status: 409,
      },
    }),
    interrupt: taskControl,
    raise: oc
      .errors({
        TASK_NOT_FOUND: { message: 'no task has that ID', status: 404 },
        TASK_NOT_AT_LIMIT: { message: 'the task is not paused at its limit', status: 409 },
        LIMIT_NOT_RAISED: { message: 'the new limits are not above the old ones', status: 409 },
      })
      .input(
        z
          .strictObject({
            taskID: z.string().min(1),
            turns: z.int().positive().optional(),
            dollars: z.number().positive().optional(),
          })
          .refine((input) => input.turns !== undefined || input.dollars !== undefined, {
            message: 'a raise sets turns, dollars or both',
          }),
      )
      .output(
        z.object({
          taskID: z.string(),
          state: hostTaskStateSchema,
          isPauseRequested: z.boolean(),
          turns: z.int().positive().nullable(),
          dollars: z.number().positive().nullable(),
        }),
      ),
  },
  sessions: {
    issueCode: oc
      .input(z.object({ scope: z.enum(['full', 'device']).optional() }).optional())
      .output(z.object({ code: z.string(), expiresAt: z.date() })),
    list: oc.output(z.array(hostSessionSchema)),

    label: oc
      .errors({
        SESSION_NOT_FOUND: {
          message: 'no device session that is still signed in has that ID',
          status: 404,
        },
        LABEL_INVALID: { message: 'a label holds 1 to 100 characters besides spaces', status: 400 },
      })
      .input(z.strictObject({ sessionID: z.string().min(1), label: z.string() }))
      .output(z.object({ sessionID: z.string(), label: z.string() })),
  },
  passkeys: hostPasskeyContract,
  memory: {
    proposals: {
      list: memory.output(z.array(pendingProposalSchema)),

      approve: memory
        .input(
          proposalAnswerSchema.extend({
            revisionOf: versionTargetSchema.optional(),
            ignoreCloseMatch: z.boolean().optional(),
            editedText: itemTextSchema.optional(),
          }),
        )
        .output(approvalResultSchema),

      reject: memory
        .input(proposalAnswerSchema.extend({ reason: z.string().max(500).regex(/\S/u).optional() }))
        .output(z.object({ proposalID: z.string() })),
    },

    subjects: memory.output(z.object({ items: subjectCountSchema, proposals: subjectCountSchema })),
    items: {
      read: memory.input(z.strictObject({ itemID: z.string().min(1) })).output(itemHistorySchema),

      edit: memory
        .input(versionTargetSchema.extend({ text: itemTextSchema }))
        .output(versionRefSchema),
      retire: memory.input(versionTargetSchema).output(versionRefSchema),
      restore: memory.input(versionTargetSchema).output(versionRefSchema),

      forget: memory
        .input(versionTargetSchema)
        .output(z.object({ itemID: z.string(), backup: forgetBackupSchema })),
      forgetAll: memory.output(forgottenItemsSchema),
      pin: memory
        .input(z.strictObject({ itemID: z.string().min(1), isPinned: z.boolean() }))
        .output(z.object({ itemID: z.string(), isPinned: z.boolean() })),
    },
  },
  skills: {
    proposals: {
      list: skills.output(z.array(pendingSkillProposalSchema)),

      approve: skills
        .input(skillAnswerSchema.extend({ files: z.array(skillFileSchema).min(1).optional() }))
        .output(
          z.object({ proposalID: z.string(), approvalID: z.string(), skillHash: z.string() }),
        ),

      reject: skills
        .input(skillAnswerSchema.extend({ reason: z.string().max(500).regex(/\S/u) }))
        .output(z.object({ proposalID: z.string() })),
    },
    written: {
      list: skills.output(z.array(writtenSkillSchema)),

      resolve: skills
        .input(
          z.strictObject({
            approvalID: z.string().min(1),
            keep: z.enum(['nixie', 'definitions']),
          }),
        )
        .output(z.object({ approvalID: z.string(), keep: z.enum(['nixie', 'definitions']) })),
    },
  },
  rules: {
    list: rules.output(z.array(ruleInForceSchema)),
    conflicts: rules.output(z.array(ruleConflictSchema)),

    resolve: rules
      .errors({
        DEFINITIONS_NOT_STARTED: {
          message: 'nixie has not started its definitions yet',
          status: 503,
        },
      })
      .input(z.strictObject({ ruleID: z.string().min(1), keep: z.enum(['nixie', 'repo']) }))
      .output(
        z.object({ ruleID: z.string(), changeID: z.string(), keep: z.enum(['nixie', 'repo']) }),
      ),

    proposals: {
      list: rules.output(z.array(pendingRuleProposalSchema)),
      approve: rules.input(ruleProposalAnswerSchema).output(z.object({ proposalID: z.string() })),
      reject: rules.input(ruleProposalRejectionSchema).output(z.object({ proposalID: z.string() })),
    },
  },
  definitions: {
    resolve: definitions
      .input(z.strictObject({ definitionID: z.string().min(1), keep: z.enum(['nixie', 'repo']) }))
      .output(
        z.object({
          definitionID: z.string(),
          changeID: z.string(),
          keep: z.enum(['nixie', 'repo']),
        }),
      ),
  },
  actions: {
    proposals: {
      list: actions.output(z.array(actionProposalSchema)),
      approve: actions.input(ruleProposalAnswerSchema).output(z.object({ proposalID: z.string() })),
      reject: actions.input(actionRejectionSchema).output(z.object({ proposalID: z.string() })),
    },
  },
  mandates: hostMandatesContract,
  mcp: hostMcpContract,
  budgets: hostBudgetsContract,
  places: {
    list: places.output(z.array(placeEntrySchema)),

    markKnown: places
      .input(
        z.strictObject({
          destination: z.string().min(1).max(500),
          name: z.string().min(1).max(200).optional(),
        }),
      )
      .output(z.object({ place: placeEntrySchema, isNew: z.boolean() })),

    unmark: places
      .input(z.strictObject({ placeID: z.string().min(1) }))
      .output(z.object({ placeID: z.string() })),
  },
  turnInputs: turnInputsContract,
  prompts: {
    proposals: {
      list: prompts.output(z.array(pendingPromptProposalSchema)),

      approve: prompts
        .input(
          promptAnswerSchema.extend({
            entry: promptEntrySchema.optional(),
            files: z.array(promptPartFileSchema).optional(),
          }),
        )
        .output(
          z.object({ proposalID: z.string(), approvalID: z.string(), proposalHash: z.string() }),
        ),

      reject: prompts
        .input(promptAnswerSchema.extend({ reason: z.string().max(500).regex(/\S/u) }))
        .output(z.object({ proposalID: z.string() })),
    },
  },
};

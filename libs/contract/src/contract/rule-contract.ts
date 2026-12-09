import { z } from 'zod';
import { reusedIDErrors } from './reused-id-errors';
import { ruleConditionSchema } from './rule-condition-schema';
import { ruleConflictSchema } from './rule-conflict-schema';
import { signedIn } from './signed-in';

const ruleIDSchema = z.string().min(1).max(200);

// The definitions and the host take a rule ID of any length, so a conflict can hold one that the
// edit and removal calls refuse.
const conflictRuleIDSchema = z.string().min(1);
const revisionSchema = z.int().positive();

const ruleSchema = z.object({
  ruleID: z.string(),
  revision: revisionSchema,
  sentence: z.string(),
  outcome: z.enum(['allow', 'ask', 'deny']),
  destinations: z.array(z.string()),
  condition: ruleConditionSchema.optional(),
});

const notFound = { NOT_FOUND: { message: 'No rule has this ID', status: 404 } };

const ruleChange = signedIn.errors(reusedIDErrors).errors({
  ...notFound,
  CONFLICT: {
    message: 'The rule changed since the notice showed it',
    status: 409,
    data: z.object({ revision: revisionSchema }),
  },
  NOT_ALLOWED: {
    message: 'The rule takes no such change',
    status: 403,
    data: z.object({ reason: z.enum(['widens', 'empty', 'mandate']) }),
  },
});

const currentHashSchema = z.object({ current: z.object({ actionHash: z.string() }) });

const closedStateSchema = z.object({
  state: z.enum(['approved', 'declined', 'lapsed', 'withdrawn']),
});

const proposalIDSchema = z.string().min(1).max(64);
const ruleFormSchema = z.record(z.string(), z.unknown());

const mandateRuleSchema = z.object({
  ruleID: z.string(),
  sentence: z.string(),
  condition: ruleConditionSchema.optional(),
});

const mandateSchema = z.object({
  mandateID: z.string(),
  title: z.string().nullable(),
  rules: z.array(mandateRuleSchema),
  startedAt: z.date(),
  expires: z.date(),
});

const expiryRefusalSchema = z.discriminatedUnion('reason', [
  z.object({ reason: z.literal('expires_past'), now: z.string() }),
  z.object({
    reason: z.literal('expires_beyond_max'),
    maxHours: z.number(),
    latestExpiry: z.string(),
  }),
]);

const faultsSchema = z.object({
  faults: z.array(z.string()),
  expiry: expiryRefusalSchema.optional(),

  // the vault group names of a mandate that no group holds
  unknownGroups: z.array(z.string()).optional(),
});

const invalid = {
  INVALID: {
    message: 'The rule or the mandate breaks the rule format or its limits',
    status: 400,
    data: faultsSchema,
  },
};

const destinationsSchema = z.array(z.string().regex(/^\S+$/u)).max(100);

// a rule that an undo left as it was, because someone changed it after the approval
const leftRuleSchema = z.object({ ruleID: z.string(), reason: z.literal('edited') });

const undoneTaskRulesSchema = z.object({
  undone: z.array(z.string()),
  left: z.array(leftRuleSchema),
});

export const ruleContract = {
  readRule: signedIn
    .errors(notFound)
    .input(z.object({ ruleID: conflictRuleIDSchema }))
    .output(ruleSchema),

  listConflicts: signedIn.output(z.array(ruleConflictSchema)),

  resolveConflict: signedIn
    .errors({
      NOT_FOUND: { message: 'The rule has no conflict with the repo', status: 404 },
      CONFLICT: { message: 'The conflict changed since the page showed it', status: 409 },
      NOT_STARTED: { message: 'Rule definitions are not ready yet', status: 503 },
    })
    .input(
      z.object({
        ruleID: conflictRuleIDSchema,
        keep: z.enum(['nixie', 'repo']),
        changeID: z.string().min(1),
        repoHash: z.string().nullable(),
      }),
    )
    .output(z.object({ ruleID: z.string(), keep: z.enum(['nixie', 'repo']) })),

  removeRule: ruleChange
    .input(z.object({ ruleID: ruleIDSchema, revision: revisionSchema, clientActionID: z.uuid() }))
    .output(z.object({ ruleID: z.string() })),

  editRule: ruleChange
    .input(
      z.object({
        ruleID: ruleIDSchema,
        revision: revisionSchema,
        destinations: destinationsSchema,
        clientActionID: z.uuid(),
      }),
    )
    .output(z.object({ ruleID: z.string(), revision: revisionSchema })),

  undoTaskRules: signedIn
    .errors(reusedIDErrors)
    .errors({
      NOT_FOUND: { message: "No approval of a job's rules has this ID", status: 404 },
      NOT_STARTED: { message: 'Rule definitions are not ready yet', status: 503 },
    })
    .input(z.object({ proposalID: proposalIDSchema, clientActionID: z.uuid() }))
    .output(undoneTaskRulesSchema),

  editProposedRule: signedIn
    .errors(reusedIDErrors)
    .errors({
      ...invalid,
      NOT_FOUND: { message: 'No proposed rule has this ID', status: 404 },
      CONFLICT: {
        message: 'The proposed rule changed since the card showed it',
        status: 409,
        data: currentHashSchema,
      },
      CLOSED: {
        message: 'The proposed rule is no longer open',
        status: 409,
        data: closedStateSchema,
      },
    })
    .input(
      z.object({
        proposalID: proposalIDSchema,
        actionHash: z.string(),
        rule: ruleFormSchema,
        clientActionID: z.uuid(),
      }),
    )
    .output(z.object({ proposalID: z.string() })),

  proposeMandate: signedIn
    .errors(reusedIDErrors)
    .errors(invalid)
    .input(
      z.object({
        title: z.string(),
        rules: z.array(ruleFormSchema),
        expires: z.string().optional(),
        clientActionID: z.uuid(),
      }),
    )
    .output(z.object({ proposalID: z.string(), mandateID: z.string(), expires: z.date() })),

  listMandates: signedIn.output(z.object({ mandates: z.array(mandateSchema) })),

  endMandate: signedIn
    .errors(reusedIDErrors)
    .errors({ NOT_FOUND: { message: 'No mandate has this ID', status: 404 } })
    .input(z.object({ mandateID: z.string().min(1).max(64), clientActionID: z.uuid() }))
    .output(z.object({ mandateID: z.string(), state: z.enum(['ended', 'expired']) })),
};

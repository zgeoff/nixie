import { collectStandingRules, readMandateList, readRulesInForce } from '@heynixie/definitions';
import type { ListedMandate, StandingRule } from '@heynixie/definitions';
import type { JSONObject } from '@heynixie/log/records';
import type { RuleCondition } from '@heynixie/policy/rules';
import { ruleGroupNames } from '@heynixie/policy/rules';
import type { ProposalContext } from '@heynixie/proposals';
import { readOpenProposals, renderSeen } from '@heynixie/proposals';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

const rulesListToolName = 'rule.list';
const sentencesSchema = z.array(z.string());

const conditionShape = {
  note: z.string().describe('what the rule\u2019s condition means, in the author\u2019s words'),
  noteBy: z.enum(['you', 'nixie']),
  words: z.string(),
  source: z.string().describe('the raw CEL'),
};

const conditionsSchema = z.array(z.strictObject({ rule: wholeNumber(), ...conditionShape }));

const nestedItemSchema = z.strictObject({
  mandate: z.string(),
  proposalID: z.string(),
  title: z.string().nullable().describe('null once forgotten'),
  state: z.enum(['pending', 'active', 'rejected', 'lapsed', 'ended', 'expired']),
  expires: z.string().describe('ISO in UTC'),
  seen: z
    .string()
    .exactOptional()
    .describe(
      'a pending mandate only: seen <time> once the owner had its card on screen, else not seen yet',
    ),
  rules: sentencesSchema,
  conditions: conditionsSchema,
});

const mandatesSchema = z.array(nestedItemSchema);

const rulesSchema = z.array(
  z.strictObject({
    rule: z.string(),
    sentence: z.string(),
    condition: z.strictObject(conditionShape).exactOptional(),
  }),
);

const outputSchema = z.strictObject({
  mandates: mandatesSchema,
  rules: rulesSchema,
});

// Declares read, so the starter rule that allows reads lets it through in the conversation.
export function buildRulesListTool(
  context: Pick<ProposalContext, 'log' | 'clock'>,
  ownerName: string,
): ToolDefinition {
  return defineTool({
    name: rulesListToolName,
    description:
      'Lists your 50 newest mandates and the standing allow and ask rules of this ' +
      'conversation, each with its ID and its rules in words. A mandate also shows its ' +
      'proposal ID, title, expiry and state, which is pending while it waits for {{ owner.name }} on a ' +
      'card, then active, rejected, lapsed, ended or expired. Use it before ' +
      'rule.propose_mandate, to see what you may already do without asking. A rule with a ' +
      'condition also shows its note, the condition in words and the raw CEL. Deny rules ' +
      'are left out.',
    input: z.strictObject({}),
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { mandates: 'owner_data', rules: 'owner_data' },
    },
    execution: 'direct',
    run: async () => {
      const now = context.clock.now();

      const mandates = await readMandateList(context.log, now, ownerName);
      const inForce = await readRulesInForce(context.log.writer.db);
      const open = await readOpenProposals(context.log.writer.db, now);

      const firstSeen = new Map(open.map((row) => [row.shortID, row.firstSeenAt]));

      const groupNames = await ruleGroupNames.read(context.log.writer.db);

      return {
        status: 'ok',
        result: {
          mandates: mandates.map((mandate) => toMandateJSON(mandate, firstSeen)),
          rules: collectStandingRules(inForce, now, groupNames, ownerName).map((rule) =>
            toRuleJSON(rule),
          ),
        },
      };
    },
  });
}

function toMandateJSON(
  mandate: ListedMandate,
  firstSeen: ReadonlyMap<string, number | null>,
): JSONObject {
  const seenAt = firstSeen.get(mandate.shortID) ?? null;

  return {
    mandate: mandate.mandateID,
    proposalID: mandate.shortID,
    title: mandate.title,
    state: mandate.state,
    expires: new Date(mandate.expires).toISOString(),
    ...(mandate.state === 'pending' ? { seen: renderSeen(seenAt) } : {}),
    rules: [...mandate.sentences],
    conditions: mandate.conditions.map((condition) => ({
      rule: condition.rule,
      ...toJSONCondition(condition),
    })),
  };
}

function toJSONCondition(condition: RuleCondition): JSONObject {
  return {
    note: condition.note,
    noteBy: condition.noteBy,
    words: condition.words,
    source: condition.source,
  };
}

function toRuleJSON(rule: StandingRule): JSONObject {
  return {
    rule: rule.ruleID,
    sentence: rule.sentence,
    ...(rule.condition === undefined ? {} : { condition: toJSONCondition(rule.condition) }),
  };
}

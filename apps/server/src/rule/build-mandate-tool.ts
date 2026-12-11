import { readMessageTimeZone } from '@heynixie/connectors/time';
import { mandateInputSchema, writeMandateProposal } from '@heynixie/definitions';
import type { MandateRefusal, VaultGroupShortIDReader } from '@heynixie/definitions';
import { withWriteTransaction } from '@heynixie/log/records';
import { listUncoveredMemoryWrites } from '@heynixie/policy/rules';
import type { ProposalConfig, ProposalContext } from '@heynixie/proposals';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { memoryRuleArguments } from './memory-rule-arguments';

export const mandateToolName = 'rule.propose_mandate';

const memoryArgumentLines = Object.entries(memoryRuleArguments)
  .map(([tool, names]) => `${tool}: ${names.join(', ')}`)
  .join('; ');

// The text that tells the model how a rule reaches the memory writes. The arguments in it are the
// ones that the memory tools declare, which a test checks against their input schemas.
export function buildMandateDescription(maxHours: number): string {
  return (
    'Proposes a mandate, a set of allow rules that end on their own at a set time, such as ' +
    'full authority over calendar invites today, and returns its ID, its expiry and each ' +
    'rule in words. Use it when {{ owner.name }} wants you to act without asking for a ' +
    'while. To trust a website or an address for good, use place.propose. Check rule.list ' +
    'first, because a mandate may already cover the calls. {{ owner.nameAtSentenceStart }} ' +
    'approves it on a card before any rule takes effect. A mandate lasts at most ' +
    `${String(maxHours)} hours, and ends at the next midnight when expires is left out. ` +
    'When that midnight is further off than the limit, give expires. ' +
    'For memory, a rule by tool name, with memory.remember, memory.edit, memory.retire or ' +
    'memory.pin, covers the same writes as a rule by the effect memory_write, and a write no ' +
    'rule covers waits for review. A rule that covers memory.edit also covers ' +
    'memory.retopic. Self-notes need a check that subject eq self, a write from a photo ' +
    'needs a check on an image argument, and memory.unpin needs a rule by its tool name. ' +
    `The arguments a rule can check, by tool: ${memoryArgumentLines}. For a memory tidy-up, ` +
    'propose one rule with tools memory.edit, memory.retire and memory.pin, and one with ' +
    'tools memory.remember and memory.edit and a check that subject eq self. memoryGaps ' +
    'lists the memory writes each rule leaves uncovered.'
  );
}

export interface MandateToolOptions {
  readonly context: ProposalContext;
  readonly proposalConfig?: ProposalConfig | undefined;
  readonly maxHours: number;
  readonly defaultZone: string;
  readonly readVaultGroupShortIDs: VaultGroupShortIDReader;
}

const nestedItemSchema = z.strictObject({ rule: wholeNumber(), uncovered: z.array(z.string()) });
const memoryGapsSchema = z.array(nestedItemSchema);

const outputSchema = z.strictObject({
  status: z.string(),
  proposalID: z.string(),
  mandateID: z.string(),
  expires: z.string(),
  sentences: z.array(z.string()),
  memoryGaps: memoryGapsSchema,
});

// Declares note, because its call only writes a proposal that the owner answers on a card. The
// conversation holds it alone, so no task or job can call it.
export function buildMandateTool(options: MandateToolOptions): ToolDefinition {
  const context = options.context;

  return defineTool({
    name: mandateToolName,
    description: buildMandateDescription(options.maxHours),
    input: mandateInputSchema,
    output: outputSchema,
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        status: 'owner_data',
        proposalID: 'owner_data',
        mandateID: 'owner_data',
        expires: 'owner_data',
        sentences: 'owner_data',
        memoryGaps: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, toolContext) => {
      const input = call.input;

      const proposed = await withWriteTransaction(context.log.writer, async (tx) => {
        await toolContext.run.requireUncut?.(tx);

        return writeMandateProposal(
          tx,
          { ...context, proposalConfig: options.proposalConfig },
          {
            maxHours: options.maxHours,
            readZone: async (reader) => {
              const zone = await readMessageTimeZone({
                writer: { ...context.log.writer, db: reader },
              });

              return zone ?? options.defaultZone;
            },
            readVaultGroupShortIDs: options.readVaultGroupShortIDs,
          },
          { input, proposedBy: 'nixie', thread: toolContext.run.thread },
        );
      });

      if (proposed.status === 'refused') {
        return { status: 'error', message: formatRefusal(proposed) };
      }

      return {
        status: 'ok',
        result: {
          status: 'pending',
          proposalID: proposed.shortID,
          mandateID: proposed.mandateID,
          expires: new Date(proposed.expires).toISOString(),
          sentences: [...proposed.sentences],
          memoryGaps: input.rules.flatMap((rule, index) => {
            const uncovered = listUncoveredMemoryWrites(rule);

            return uncovered.length === 0 ? [] : [{ rule: index + 1, uncovered: [...uncovered] }];
          }),
        },
      };
    },
  });
}

function formatRefusal(refusal: MandateRefusal): string {
  return match(refusal)
    .with(
      { reason: 'invalid_condition' },
      (invalid) =>
        `The mandate was refused: ${invalid.faults.join('; ')}. Fix each fault and propose again. A condition stays inside the subset, and a note says what it means.`,
    )
    .with(
      { reason: 'unknown_vault_group' },
      (unknown) =>
        `The mandate was refused: unknown_vault_group. names: ${unknown.names.join(', ')}. Propose again with only the names of groups the vault holds.`,
    )
    .with(
      { reason: 'expires_past' },
      (past) =>
        `The mandate was refused: expires_past. now: ${past.now}. Propose again with expires after now, or leave expires out for the next midnight.`,
    )
    .with(
      { reason: 'expires_beyond_max' },
      (beyond) =>
        `The mandate was refused: expires_beyond_max. maxHours: ${beyond.maxHours}. latestExpiry: ${beyond.latestExpiry}. Propose again with expires at or before latestExpiry.`,
    )
    .exhaustive();
}

import type { Operation, ReadTx, WriteTx } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { VersionedCore } from '@heynixie/versions';
import type { z } from 'zod';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { RuleBody } from '../types.ts';
import {
  endMandateInputSchema,
  endMandateOutputSchema,
  endMandateRefusalSchema,
} from './constants.ts';
import type { MandateRow, Mandates } from './create-mandates.ts';
import { parseRuleIDs } from './parse-rule-ids.ts';

export interface EndMandateDeps {
  readonly items: Pick<
    VersionedCore<'rules', 'rule', RulesTables, RuleBody, never>,
    'list' | 'retire'
  >;
  readonly writeEnded: Mandates['writeEnded'];
}

type EndMandateOutput = z.output<typeof endMandateOutputSchema>;

// Ends a mandate before its time: every rule still as the mandate wrote it is retired in one commit,
// and one you changed since stays. It only narrows what may run.
export function buildEndMandate(
  deps: EndMandateDeps,
): Operation<
  RulesScope,
  z.output<typeof endMandateInputSchema>,
  EndMandateOutput,
  z.output<typeof endMandateRefusalSchema>
> {
  return {
    description:
      'Ends a mandate before its time and retires its rules, and returns the ones it retired. A rule that was changed since, or that nixie can not read, is not retired, and is returned as kept.',
    input: endMandateInputSchema,
    output: endMandateOutputSchema,
    refusal: endMandateRefusalSchema,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `End the mandate ${input.mandate}`, fields: [] }),
    apply: async (tx, input) => {
      const row = await readMandate(tx, input.mandate);

      if (row === null) {
        return refuse({ code: 'missing' as const });
      }

      if (row.ended !== null || row.expires_at_ms <= tx.nowMs) {
        return refuse({ code: 'ended' as const });
      }

      const ended = await writeRulesRetired(deps, tx, row);

      await deps.writeEnded(tx, row, 'early');

      return done(ended);
    },
  };
}

async function readMandate(tx: ReadTx<RulesScope>, shortID: string): Promise<MandateRow | null> {
  const row = await tx.db
    .selectFrom('rules_mandates')
    .selectAll()
    .where('short_id', '=', shortID)
    .executeTakeFirst();

  return row ?? null;
}

async function writeRulesRetired(
  deps: EndMandateDeps,
  tx: WriteTx<RulesScope>,
  row: MandateRow,
): Promise<EndMandateOutput> {
  const written = await tx.db
    .selectFrom('rules_mandate_rules')
    .select(['item_id', 'version'])
    .where('action_id', '=', row.action_id)
    .execute();

  const versions = new Map(written.map((rule) => [rule.item_id, rule.version]));

  const heads = await deps.items.list(tx, { state: 'active' });

  const retired: string[] = [];
  const kept: string[] = [];

  for (const ruleID of parseRuleIDs(row.rule_ids)) {
    const head = heads.find((one) => one.item.id === ruleID);

    if (head !== undefined && head.version === versions.get(ruleID)) {
      const result = await deps.items.retire(tx, head.item, head.version);

      // One that can't be read can't be retired, so it is told apart from those that were.
      (result.kind === 'applied' ? retired : kept).push(head.shortID);
    } else if (head !== undefined) {
      kept.push(head.shortID);
    }
  }

  return { retired, kept };
}

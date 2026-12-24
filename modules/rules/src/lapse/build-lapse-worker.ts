import type { ReadTx, Worker } from '@heynixie/kernel';
import { LAPSE_EVERY_MS, RULE_LAPSED_KIND } from '../constants.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { StoredRule } from '../types.ts';

// Records the end of each version of an ask or a deny rule once, because access widens then.
export function buildLapseWorker(
  readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>,
): Worker<RulesScope> {
  return {
    name: 'rule-lapses',
    runsWhileHeld: true,
    everyMs: LAPSE_EVERY_MS,
    work: async (context) => {
      await context.write(async (tx) => {
        const lapsed = await tx.db.selectFrom('rules_lapses').selectAll().execute();

        const recorded = new Set(lapsed.map((row) => `${row.item_id}:${String(row.version)}`));

        const stored = await readActiveRules(tx);

        const due = stored.filter(
          (rule) =>
            rule.body !== null &&
            rule.body.ruling !== 'allow' &&
            rule.body.expiresAtMs !== undefined &&
            rule.body.expiresAtMs <= context.atMs &&
            !recorded.has(`${rule.item.id}:${String(rule.version)}`),
        );

        for (const rule of due) {
          await tx.append({
            kind: RULE_LAPSED_KIND,
            subject: { type: 'rules.rule', id: rule.item.id },
            clear: { version: rule.version },
          });
        }
      });
    },
  };
}

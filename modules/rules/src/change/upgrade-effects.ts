import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { MANDATE_RULE_WRITTEN_KIND } from '../mandate/constants.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { RuleBody } from '../types.ts';
import type { RuleItems } from './create-rule-items.ts';

export type ConvertEffects = (
  body: RuleBody,
  installed: readonly string[],
) => { body: RuleBody; review: boolean; extra: RuleBody | null } | null;

export async function upgradeEffects(
  tx: WriteTx<RulesScope>,
  items: RuleItems,
  convert: ConvertEffects,
) {
  const whole = await tx.readIsWhole(['rule-versions', 'rule-mandate-rules']);

  invariant(whole, 'Cannot upgrade incomplete rule history.');

  const known = tx.wired.readInstalled();

  const effects = [
    ...new Set([
      ...known.operations.flatMap((op): readonly string[] =>
        op.effects.length === 0 ? [op.operation] : op.effects,
      ),
      ...known.works,
    ]),
  ];

  const heads = await items.list(tx, { state: 'any' });

  for (const head of heads) {
    const previous = await items.read(tx, head.item);

    if (previous.kind !== 'found') {
      continue;
    }

    const result = convert(previous.item.body, effects);

    if (result === null) {
      continue;
    }

    const body = result.review ? { ...result.body, needsReview: true as const } : result.body;

    const edit = await items.edit(tx, head.item, { base: head.version, body });

    invariant(edit.kind === 'applied' || edit.kind === 'unchanged', 'Could not update a rule.');

    if (edit.kind === 'applied') {
      const mandate = await tx.db
        .selectFrom('rules_mandate_rules')
        .selectAll()
        .where('item_id', '=', head.item.id)
        .where('version', '=', head.version)
        .executeTakeFirst();

      if (mandate !== undefined) {
        await tx.append({
          kind: MANDATE_RULE_WRITTEN_KIND,
          subject: { type: 'rules.rule', id: head.item.id },
          clear: {
            actionID: mandate.action_id,
            expiresAtMs: mandate.expires_at_ms,
            version: edit.item.version,
          },
        });
      }
    }

    if (result.extra !== null) {
      invariant(result.extra.ruling !== 'allow', 'Never duplicate an allow during a rule upgrade.');

      const added = await items.write(tx, { ...result.extra, needsReview: true });

      invariant(added.kind === 'applied', 'Could not keep an earlier restriction.');

      if (head.state === 'retired') {
        await items.retire(tx, added.item.item, added.item.version);
      }
    }
  }
}

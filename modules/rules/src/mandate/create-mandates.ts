import type { ReadTx, SubjectID, WiredPort, WriteTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import {
  MANDATE_ENDED_KIND,
  MANDATE_OPENED_KIND,
  MANDATE_READ_LIMIT,
  PROPOSE_MANDATE_OPERATION,
} from './constants.ts';
import { parseMandateInput } from './parse-mandate-input.ts';

export interface MandateNews {
  readonly mandateID: SubjectID<'rules.mandate'>;

  // the proposal, whose forget takes the title from later news and leaves the news already told
  readonly actionID: string;
  readonly event: 'started' | 'ended' | 'expired';
  readonly title: string | null;
  readonly expiresAtMs: number;
}

export interface MandatesDeps {
  // The versions of the rules in force, by ID.
  readonly readInForce: (tx: ReadTx<RulesScope>) => Promise<ReadonlyMap<string, number>>;

  // Tells the assistant in the same commit; it does nothing when nobody hears the news.
  readonly tellNews: WiredPort<[news: MandateNews], void>;
}

interface OpenedMandate {
  readonly actionID: string;
  readonly ruleIDs: readonly string[];
  readonly title: string;
  readonly expiresAtMs: number;
}

export type MandateRow = RulesTables['rules_mandates'];

export interface Mandates {
  // Gives the new mandate's short ID.
  readonly writeOpened: (tx: WriteTx<RulesScope>, opened: OpenedMandate) => Promise<string>;
  readonly writeEnded: (
    tx: WriteTx<RulesScope>,
    row: MandateRow,
    ended: 'early' | 'expired',
  ) => Promise<void>;

  // Ends the mandate that wrote the rule when it holds no rule any more.
  readonly writeEmptyEnded: (tx: WriteTx<RulesScope>, ruleID: string) => Promise<void>;

  // Ends each mandate that ran out, and gives when the next one does.
  readonly writeExpired: (tx: WriteTx<RulesScope>) => Promise<number | null>;
}

// The life of each mandate, from the yes that opens it to its one end, with the news of both.
export function createMandates(deps: MandatesDeps): Mandates {
  const writeEnded: Mandates['writeEnded'] = async (tx, row, ended) => {
    await tx.append({
      kind: MANDATE_ENDED_KIND,
      subject: { type: 'rules.mandate', id: row.mandate_id },
      clear: { ended },
    });

    await deps.tellNews(tx.wired, {
      mandateID: toTagged<SubjectID<'rules.mandate'>>(row.mandate_id),
      actionID: row.action_id,
      event: ended === 'early' ? 'ended' : 'expired',
      title: await readTitle(tx, row.action_id),
      expiresAtMs: row.expires_at_ms,
    });
  };

  return {
    writeOpened: async (tx, opened) => {
      const mandate = tx.newSubject('rules.mandate');

      const envelope = await tx.append({
        kind: MANDATE_OPENED_KIND,
        subject: mandate,
        clear: {
          actionID: opened.actionID,
          ruleIDs: [...opened.ruleIDs],
          expiresAtMs: opened.expiresAtMs,
        },
      });

      await deps.tellNews(tx.wired, {
        mandateID: mandate.id,
        actionID: opened.actionID,
        event: 'started',
        title: opened.title,
        expiresAtMs: opened.expiresAtMs,
      });

      return envelope.shortID ?? mandate.id;
    },
    writeEnded,
    writeEmptyEnded: async (tx, ruleID) => {
      const row = await tx.db
        .selectFrom('rules_mandates')
        .innerJoin(
          'rules_mandate_rules',
          'rules_mandate_rules.action_id',
          'rules_mandates.action_id',
        )
        .selectAll('rules_mandates')
        .where('rules_mandate_rules.item_id', '=', ruleID)
        .where('rules_mandates.ended', 'is', null)
        .where('rules_mandates.expires_at_ms', '>', tx.nowMs)
        .executeTakeFirst();

      if (row === undefined) {
        return;
      }

      const inForce = await deps.readInForce(tx);

      const written = await tx.db
        .selectFrom('rules_mandate_rules')
        .select(['item_id', 'version'])
        .where('action_id', '=', row.action_id)
        .execute();

      if (!written.some((rule) => inForce.get(rule.item_id) === rule.version)) {
        await writeEnded(tx, row, 'early');
      }
    },
    writeExpired: async (tx) => {
      const rows = await tx.db
        .selectFrom('rules_mandates')
        .selectAll()
        .where('ended', 'is', null)
        .orderBy('expires_at_ms')
        .execute();

      for (const row of rows.filter((one) => one.expires_at_ms <= tx.nowMs)) {
        await writeEnded(tx, row, 'expired');
      }

      return rows.find((row) => row.expires_at_ms > tx.nowMs)?.expires_at_ms ?? null;
    },
  };
}

// The title is in the proposal alone, so a forget of that takes it.
async function readTitle(tx: ReadTx<RulesScope>, actionID: string): Promise<string | null> {
  const proposals = await tx.readOwnActions(PROPOSE_MANDATE_OPERATION, {
    limit: MANDATE_READ_LIMIT,
  });

  const proposal = proposals.find((action) => action.id === actionID);

  return proposal === undefined ? null : (parseMandateInput(proposal.input)?.title ?? null);
}

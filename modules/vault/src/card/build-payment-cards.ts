import type { makeActionScans } from '@heynixie/connectors/computer';
import type { GuardedValue } from '@heynixie/egress/credential';
import type { Log } from '@heynixie/log/records';
import type { FillFailure } from '../dump/write-fill-failure';
import type { EntryFillRequest } from '../entry/fill-entry';
import { readCardSummary } from '../entry/read-card-summary';
import { buildCardHeldValues } from '../guard/build-card-held-values';
import { readSealedValue } from '../seal/read-sealed-value';
import { buildFillScans } from '../tool/build-fill-scans';
import type { FillScanFacts } from '../tool/build-fill-scans';
import { probeVaultEntryChanged } from '../tool/probe-vault-entry-changed';
import type { VaultTables } from '../types';
import type { VaultService } from '../vault-service';
import { cardSecretSchema } from './card-secret-schema';
import type { CardSecret } from './card-secret-schema';

export function buildPaymentCards(service: VaultService, log: Log) {
  return {
    readSummary: readCardSummary,
    probeEntryChanged: probeVaultEntryChanged,
    bindCards: service.bindCards,
    readCards: () => readCards(log),
    readEntryFacts: service.readEntryFacts,
    holdTap: service.holdTap,
    probeHeldKey: (entryID: string) => service.readHeldKey(entryID) !== null,
    fillCard: <Result>(request: EntryFillRequest, run: (card: CardSecret) => Promise<Result>) =>
      service.fillEntry<Result>(request, (sealed) =>
        run(cardSecretSchema.parse(JSON.parse(sealed))),
      ),
    buildHeldValues: buildCardHeldValues,
    buildScans: (
      scans: ReturnType<typeof makeActionScans>,
      card: CardSecret,
      sender: NonNullable<FillScanFacts['sender']>,
    ) =>
      buildFillScans(scans, {
        secrets: [card.number],
        codes: [card.code],
        sender,
        guard: service.guard,
      }),
    readScrubber: service.guard.readScrubber,
    writeFillFailure: (failure: FillFailure, extra: readonly GuardedValue[]) =>
      service.writeFillFailure(failure, { guard: service.guard, extra }),
  };
}

async function readCards(log: Log) {
  const rows = await log.writer.db
    .$extendTables<VaultTables>()
    .selectFrom('vault_entries')
    .leftJoin('vault_groups', 'vault_groups.group_id', 'vault_entries.group_id')
    .select(['account', 'fingerprint', 'label_key_id', 'is_locked', 'vault_groups.name as group'])
    .where('kind', '=', 'card')
    .where('state', '!=', 'forgotten')
    .orderBy('vault_entries.updated_sequence')
    .execute();

  return Promise.all(
    rows.map(async (row) => ({
      account: row.account,
      fingerprint: row.fingerprint,
      label: await readSealedValue(log, row.label_key_id, 'label'),
      group: row.group ?? '',
      isLocked: row.is_locked === 1,
    })),
  );
}

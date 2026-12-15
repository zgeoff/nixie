import type { GuardedValue } from '@heynixie/egress/credential';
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

type Scans = Parameters<typeof buildFillScans>[0];

interface Request extends EntryFillRequest {
  readonly entryID: string;
  readonly scans: Scans;
  readonly sender: NonNullable<FillScanFacts['sender']>;
}

interface Fill {
  readonly secret: CardSecret;
  readonly held: readonly GuardedValue[];
  readonly scans: Scans;
  readonly holdsKey: boolean;
}

export function buildPaymentCards(service: VaultService) {
  const log = service.context.log;

  return {
    bindCards: service.bindCards,
    readEntries: async () => {
      const entries = await log.writer.db
        .$extendTables<VaultTables>()
        .selectFrom('vault_entries as entry')
        .leftJoin('vault_groups as group', 'group.group_id', 'entry.group_id')
        .select([
          'entry.account',
          'entry.label_key_id',
          'entry.fingerprint',
          'entry.is_locked',
          'group.name',
        ])
        .where('entry.kind', '=', 'card')
        .where('entry.state', '!=', 'forgotten')
        .orderBy('entry.updated_sequence')
        .execute();

      return Promise.all(
        entries.map(async (entry) => ({
          account: entry.account,
          label: await readSealedValue(log, entry.label_key_id, 'label'),
          group: entry.name ?? '',
          fingerprint: entry.fingerprint,
          isLocked: entry.is_locked === 1,
        })),
      );
    },
    readEntryFacts: service.readEntryFacts,
    readCardSummary,
    probeCardChanged: probeVaultEntryChanged,
    readScrubber: service.guard.readScrubber,
    holdTap: service.holdTap,
    writeFillFailure: (failure: FillFailure, extra: readonly GuardedValue[]) =>
      service.writeFillFailure(failure, { guard: service.guard, extra }),
    fillCard: <Result>(request: Request, hand: (fill: Fill) => Promise<Result>) =>
      service.fillEntry(request, (sealed) => {
        const secret = cardSecretSchema.parse(JSON.parse(sealed));

        return hand({
          secret,
          held: buildCardHeldValues(request.account, secret),
          holdsKey: service.readHeldKey(request.entryID) !== null,
          scans: buildFillScans(request.scans, {
            secrets: [secret.number],
            codes: [secret.code],
            sender: request.sender,
            guard: service.guard,
          }),
        });
      }),
  };
}

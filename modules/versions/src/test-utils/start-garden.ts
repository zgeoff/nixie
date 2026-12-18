import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import type { Feature, ReadTx, WriteTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import type { VersionsResult } from '../types.ts';
import { buildGarden } from './build-garden.ts';
import type { Bed, BedChange } from './build-garden.ts';
import { getApplied } from './get-applied.ts';

type GardenFeature = ReturnType<typeof buildGarden>['feature'];

type GardenScope = GardenFeature extends Feature<infer S> ? S : never;

// The garden feature on the real kernel, through the kernel's test kit: each write runs in the
// feature's own scoped transaction, and each operation in the kernel's apply.
export async function startGarden() {
  const garden = buildGarden();

  const testHost = await startTestHost({ features: [garden.feature] });

  const seedBed = async (bed: Bed) => {
    const written = await testHost.write(garden.feature, (tx) => garden.beds.write(tx, bed));

    return getApplied(written);
  };

  return {
    beds: garden.beds,
    seed: { bed: seedBed },
    clock: testHost.clock,
    write: <T>(work: (tx: WriteTx<GardenScope>) => Promise<T>) =>
      testHost.write(garden.feature, work),
    read: <T>(work: (tx: ReadTx<GardenScope>) => Promise<T>) => testHost.read(garden.feature, work),
    change: async (input: BedChange): Promise<VersionsResult<Bed>> => {
      const result = await testHost.capability().act('garden.bed-change', input);

      invariant(result.kind === 'done', () => `the change did not run: ${result.kind}`);

      return result.value;
    },
    damage: (eventID: string) => seedDamagedPayload(testHost.store, eventID),
    recordStatements: () => testHost.store.recordStatements(),
    readEventClear: (eventID: string) =>
      testHost.store.withReadTransaction(async (tx) => {
        const db = EVENTS_OWNER.toTables(tx);

        const row = await db
          .selectFrom('events_log')
          .select(['kind', 'clear'])
          .where('event_id', '=', eventID)
          .executeTakeFirstOrThrow();

        const references = await db
          .selectFrom('events_references')
          .select(['role', 'target_type', 'target_id'])
          .where('event_id', '=', eventID)
          .orderBy('position')
          .execute();

        const clear: unknown = JSON.parse(row.clear);

        return { kind: row.kind, clear, references };
      }),
  };
}

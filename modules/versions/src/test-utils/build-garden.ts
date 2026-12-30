import { defineFeature, done } from '@heynixie/kernel';
import { toExactOptional } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ItemHead, ItemRead, VersionHead, VersionsResult, VersionsTables } from '../types.ts';
import { versioned } from '../versioned.ts';

export type GardenTables = VersionsTables<'garden', 'bed'>;

const bedSchema = z.object({ name: z.string().max(40), plants: z.array(z.string()) });

export type Bed = z.infer<typeof bedSchema>;

const bedID = z.string().min(1);
const base = z.number().int();
const flagName = z.enum(['watered', 'shaded']);

const bedChangeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('write'),
    body: bedSchema,
    flags: z.array(flagName).optional(),
  }),
  z.object({
    kind: z.literal('edit'),
    id: bedID,
    base,
    body: bedSchema,
  }),
  z.object({ kind: z.literal('retire'), id: bedID, base }),
  z.object({ kind: z.literal('restore'), id: bedID, base }),
  z.object({
    kind: z.literal('flag'),
    id: bedID,
    base,
    name: z.enum(['watered', 'shaded']),
    on: z.boolean(),
  }),
  z.object({ kind: z.literal('undo'), changeID: z.string().min(1) }),
]);

export interface BedRead {
  readonly read: ItemRead<Bed>;
  readonly history: readonly VersionHead[];
}

const NO_IMPACT = { changesData: false, undoable: false, destinations: [], widensAccess: false };

// A synthetic feature with one versioned item type, a garden bed. Its operations reach every helper
// the way a real feature's operations do, inside the kernel's own apply transaction.
export function buildGarden() {
  const beds = versioned<GardenTables>()({
    owner: 'garden',
    type: 'bed',
    body: bedSchema,
    flags: ['watered', 'shaded'],
    undo: true,
  });

  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: beds.migrations,
  });

  const change = kit.operation({
    description: 'Changes a garden bed.',
    input: bedChangeSchema,
    output: z.custom<VersionsResult<Bed>>(),
    impact: () => ({ ...NO_IMPACT, changesData: true, undoable: true }),
    describe: (input) => ({ sentence: `Change a garden bed: ${input.kind}.`, fields: [] }),
    apply: async (tx, input) => {
      const result = await runBedChange(beds, tx, input);

      return done(result);
    },
  });

  const read = kit.operation({
    description: 'Reads a garden bed and its history.',
    input: z.object({ id: bedID, version: z.number().int().optional() }),
    output: z.custom<BedRead>(),
    impact: () => NO_IMPACT,
    describe: () => ({ sentence: 'Read a garden bed.', fields: [] }),
    apply: async (tx, input) => {
      const item = { type: beds.subjectType, id: input.id };

      const itemRead = await beds.read(tx, item, input.version);
      const history = await beds.history(tx, item);

      return done({ read: itemRead, history });
    },
  });

  const list = kit.operation({
    description: 'Lists garden beds.',
    input: z.object({
      state: z.enum(['active', 'retired', 'any']).optional(),
      flag: z.enum(['watered', 'shaded']).optional(),
    }),
    output: z.custom<readonly ItemHead[]>(),
    impact: () => NO_IMPACT,
    describe: () => ({ sentence: 'List garden beds.', fields: [] }),
    apply: async (tx, input) => {
      const heads = await beds.list(tx, toExactOptional(input));

      return done(heads);
    },
  });

  const feature = kit.feature({
    operations: { 'garden.bed-change': change, 'garden.bed-read': read, 'garden.bed-list': list },
    projections: [beds.projection],
  });

  return { beds, feature, migrations: beds.migrations };
}

type Beds = ReturnType<typeof buildGarden>['beds'];

export type BedChange = z.infer<typeof bedChangeSchema>;

function runBedChange(
  beds: Beds,
  tx: Parameters<Beds['write']>[0],
  input: BedChange,
): Promise<VersionsResult<Bed>> {
  return match(input)
    .with({ kind: 'write' }, (write) =>
      beds.write(tx, write.body, toExactOptional({ flags: write.flags })),
    )
    .with({ kind: 'edit' }, (edit) =>
      beds.edit(tx, toBedRef(beds, edit.id), { base: edit.base, body: edit.body }),
    )
    .with({ kind: 'retire' }, (retire) => beds.retire(tx, toBedRef(beds, retire.id), retire.base))
    .with({ kind: 'restore' }, (restore) =>
      beds.restore(tx, toBedRef(beds, restore.id), restore.base),
    )
    .with({ kind: 'flag' }, (flag) =>
      beds.flag(tx, toBedRef(beds, flag.id), { base: flag.base, name: flag.name, on: flag.on }),
    )
    .with({ kind: 'undo' }, (undo) => beds.undo(tx, undo.changeID))
    .exhaustive();
}

function toBedRef(beds: Beds, id: string) {
  return { type: beds.subjectType, id };
}

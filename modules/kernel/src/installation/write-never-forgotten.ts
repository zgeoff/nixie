import type { KernelWriteTx } from '../kernel-parts.ts';

interface Declared {
  // the features of this start
  readonly features: ReadonlySet<string>;

  // the subject types that these features declare
  readonly types: ReadonlySet<string>;
}

// Keeps what each installed feature declares now. What a feature declared before stays while a start
// leaves it out, so nobody can forget its records in the meantime.
export async function writeNeverForgotten(ktx: KernelWriteTx, declared: Declared): Promise<void> {
  const rows = await ktx.db.selectFrom('kernel_never_forgotten').select('subject_type').execute();

  const kept = new Set(rows.map((row) => row.subject_type));

  const dropped = [...kept].filter(
    (type) => declared.features.has(type.split('.')[0] ?? type) && !declared.types.has(type),
  );

  const added = [...declared.types].filter((type) => !kept.has(type));

  if (dropped.length > 0) {
    await ktx.db
      .deleteFrom('kernel_never_forgotten')
      .where('subject_type', 'in', dropped)
      .execute();
  }

  if (added.length > 0) {
    await ktx.db
      .insertInto('kernel_never_forgotten')
      .values(added.map((type) => ({ subject_type: type })))
      .execute();
  }
}

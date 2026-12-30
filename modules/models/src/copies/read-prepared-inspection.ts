import type { PrepareContext } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { readInspectionPermission } from './read-inspection-permission.ts';
import type { InspectionLookup, PreparedInspection } from './types.ts';

export async function readPreparedInspection<Input>(
  lookup: InspectionLookup<Input>,
  input: Input,
  context: Pick<PrepareContext<ModelsScope>, 'action' | 'read'>,
): Promise<PreparedInspection | null> {
  const selected = await context.read(async (tx) => {
    const check = { ...tx, action: context.action };

    const picked = await lookup.resolve(check, input);

    return picked !== null &&
      (await readInspectionPermission(check, lookup.inspection, picked)) !== null
      ? picked
      : null;
  });

  if (selected === null) {
    return null;
  }

  const copy = await lookup.copies?.readCopyBody(selected.requestID, {
    read: (work) => context.read((tx) => work(tx.wired)),
  });

  return { selected, copy: copy ?? { kind: 'missing' } };
}

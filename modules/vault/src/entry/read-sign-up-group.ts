import { readDefaultGroup } from '../store/read-default-group';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultRowReader } from '../types';

export interface SignUpGroup {
  readonly shortID: string;
  readonly name: string;
}

// The group a sign-up lands in: the one it names, or the default group. Null when no group has the
// name.
export async function readSignUpGroup(
  reader: VaultRowReader,
  name: string | undefined,
): Promise<SignUpGroup | null> {
  const row =
    name === undefined ? await readDefaultGroup(reader) : await readGroupByName(reader, name);

  return row === undefined ? null : { shortID: row.short_id, name: row.name };
}

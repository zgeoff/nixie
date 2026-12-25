import type { InstanceWords } from '../events/constants.ts';
import type { ReadScreens } from '../serve/types.ts';
import { readInstanceRows } from './read-instance-rows.ts';

// The inputs of one instance, or null once they are gone.
export async function readInstanceInputs(
  read: ReadScreens,
  instanceID: string,
): Promise<InstanceWords['inputs'] | null> {
  const [instance] = await read((tx) => readInstanceRows(tx, { instanceIDs: [instanceID] }));

  return instance?.inputs ?? null;
}

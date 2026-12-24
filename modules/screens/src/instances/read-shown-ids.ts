import type { ScreensRead } from '../types.ts';

// Every placement of the instance, those that a later one covers too.
export async function readShownIDs(
  tx: ScreensRead,
  instanceID: string,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('screens_regions')
    .select(['shown_id', 'instance_id', 'previous_shown_id', 'previous_instance_id'])
    .where((eb) =>
      eb.or([eb('instance_id', '=', instanceID), eb('previous_instance_id', '=', instanceID)]),
    )
    .execute();

  return rows
    .flatMap((row) => [
      row.instance_id === instanceID ? row.shown_id : null,
      row.previous_instance_id === instanceID ? row.previous_shown_id : null,
    ])
    .filter((shownID) => shownID !== null);
}

import { decodeAttachment, encodeAttachment, readRecordKeys } from '@heynixie/log/records';
import type { Log } from '@heynixie/log/records';
import type { ProjectTables } from '../types';

export async function readProjectCodec(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  scope: string,
  project: string,
) {
  const row = await log.writer.db
    .$extendTables<ProjectTables>()
    .selectFrom('projects')
    .select('key_id')
    .where('scope', '=', scope)
    .where('project_id', '=', project)
    .where('state', '=', 'active')
    .executeTakeFirst();

  if (!row) {
    return null;
  }

  const keys = await readRecordKeys(log, [row.key_id]);

  const key = keys.get(row.key_id);

  if (!key) {
    return null;
  }

  return {
    seal: (slot: string, value: unknown) =>
      encodeAttachment(key, slot, {
        position: 2,
        bytes: new TextEncoder().encode(JSON.stringify(value)),
      }),
    open: async (slot: string, sealed: Uint8Array<ArrayBuffer>): Promise<unknown> => {
      const bytes = await decodeAttachment(key, slot, { position: 2, sealed });

      return JSON.parse(new TextDecoder().decode(bytes));
    },
  };
}

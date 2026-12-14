import { withWriteTransaction } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import type { BlobStore, ProjectTables } from '../types';

export function createSQLiteBlobStore(writer: Pick<Writer, 'db' | 'epoch' | 'commits'>): BlobStore {
  const readBlob = async (id: string) => {
    const row = await writer.db
      .$extendTables<ProjectTables>()
      .selectFrom('project_blobs')
      .select('sealed')
      .where('blob_id', '=', id)
      .executeTakeFirst();

    return row?.sealed ?? null;
  };

  return {
    put: (id, sealed) =>
      withWriteTransaction(writer, async (tx) => {
        const db = tx.$extendTables<ProjectTables>();

        const held = await db
          .selectFrom('project_blobs')
          .select('sealed')
          .where('blob_id', '=', id)
          .executeTakeFirst();

        if (!held) {
          await db.insertInto('project_blobs').values({ blob_id: id, sealed }).execute();
        } else if (!Buffer.from(held.sealed).equals(sealed)) {
          throw new Error('project blob already stores different bytes');
        }
      }),
    get: readBlob,
    remove: (id) =>
      withWriteTransaction(writer, async (tx) => {
        await tx
          .$extendTables<ProjectTables>()
          .deleteFrom('project_blobs')
          .where('blob_id', '=', id)
          .execute();
      }),
  };
}

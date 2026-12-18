import { collectFileFields } from '@heynixie/files';
import { z } from 'zod';
import type { CollectFileIDs, MessageType } from '../types.ts';

export interface FileIDCollector {
  readonly collect: CollectFileIDs;

  // Every type installed, which the service knows only once it starts.
  readonly setTypes: (types: ReadonlyMap<string, MessageType>) => void;
}

// Finds the files a message names from the marks on its type's schema.
export function makeCollectFileIDs(): FileIDCollector {
  const schemas = new Map<string, unknown>();

  return {
    collect: (type, value) =>
      collectFileFields(schemas.get(type), value).map((found) => found.fileID),
    setTypes: (types) => {
      for (const [name, type] of types) {
        schemas.set(name, z.toJSONSchema(type.value, { unrepresentable: 'any' }));
      }
    },
  };
}

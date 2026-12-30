import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { TasksScope } from '../../types.ts';
import { renderLastError } from '../messages/render-last-error.ts';

const definition = z.object({ name: z.string(), brief: z.string() });

const message = z.object({
  text: z.string(),
  zone: z.string().exactOptional(),
  lastError: z.string().nullable().exactOptional(),
});

interface ImportedWords {
  readonly text: string;
  readonly title?: string;
  readonly brief?: string;
  readonly zone?: string;
}

export async function readImportedWords(tx: ReadTx<TasksScope>, eventIDs: readonly string[]) {
  const events = await tx.readPayloads(eventIDs);

  return new Map<string, ImportedWords | null>(
    [...events].map(([id, event]) => {
      if (event.kind !== 'present') {
        return [id, null] as const;
      }

      const words = definition.safeParse(event.payload);

      if (words.success) {
        return [
          id,
          { text: words.data.brief, title: words.data.name, brief: words.data.brief },
        ] as const;
      }

      const body = message.safeParse(event.payload).data;

      if (body === undefined) {
        return [id, null] as const;
      }

      const { lastError, ...fields } = body;

      return [
        id,
        {
          ...fields,
          text: fields.text + renderLastError(lastError ?? null),
        },
      ] as const;
    }),
  );
}

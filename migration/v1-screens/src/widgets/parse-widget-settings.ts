import { z } from 'zod';
import type { OpenedRevision } from '../types.ts';

const named = z.looseObject({ name: z.string(), images: z.array(z.string()).optional() });

export interface WidgetSettings {
  readonly name: string;

  // the pictures that its page draws, each once, by their v1 IDs
  readonly pictureIDs: readonly string[];

  // everything else that it declares
  readonly others: Readonly<Record<string, unknown>>;
}

// The settings of a widget at one revision, or null when they don't open or have no name.
export function parseWidgetSettings(revision: Pick<OpenedRevision, 'body'>): WidgetSettings | null {
  const parsed = named.safeParse(revision.body?.manifest);

  if (!parsed.success) {
    return null;
  }

  const { name, images, ...others } = parsed.data;

  return { name, pictureIDs: [...new Set(images)], others };
}

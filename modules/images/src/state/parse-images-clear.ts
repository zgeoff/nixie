import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { IMAGE_KINDS } from '../constants.ts';

const size = z.string().regex(/^[1-9]\d*x[1-9]\d*$/u);

const drawn = z.object({
  file: z.string(),

  // the picture that the edit started from, or null for a new one
  from: z.string().nullable(),
  references: z.array(z.string()),
  profile: z.string(),
  model: z.string(),
  size,
  hasPhoto: z.boolean(),
});

const source = z.object({ type: z.string(), id: z.string() });

const imported = z.object({
  file: z.string(),

  // what the picture came from, such as a file
  sources: z.array(source),
  size,
  hasPhoto: z.boolean(),
});

const connected = z.object({ provider: z.string(), ref: z.string() });
const disconnected = z.object({ provider: z.string() });

type ImagesClear =
  | { readonly kind: typeof IMAGE_KINDS.drawn; readonly clear: z.infer<typeof drawn> }
  | { readonly kind: typeof IMAGE_KINDS.imported; readonly clear: z.infer<typeof imported> }
  | { readonly kind: typeof IMAGE_KINDS.connected; readonly clear: z.infer<typeof connected> }
  | { readonly kind: typeof IMAGE_KINDS.disconnected; readonly clear: z.infer<typeof disconnected> }
  | {
      readonly kind:
        | typeof IMAGE_KINDS.named
        | typeof IMAGE_KINDS.pinned
        | typeof IMAGE_KINDS.unpinned;
    };

// The one reader of what the events of this feature keep in the clear.
export function parseImagesClear(kind: string, clear: unknown): ImagesClear {
  return match(kind)
    .returnType<ImagesClear>()
    .with(IMAGE_KINDS.drawn, (named) => ({ kind: named, clear: parseStored(named, drawn, clear) }))
    .with(IMAGE_KINDS.imported, (named) => ({
      kind: named,
      clear: parseStored(named, imported, clear),
    }))
    .with(IMAGE_KINDS.connected, (named) => ({
      kind: named,
      clear: parseStored(named, connected, clear),
    }))
    .with(IMAGE_KINDS.disconnected, (named) => ({
      kind: named,
      clear: parseStored(named, disconnected, clear),
    }))
    .with(IMAGE_KINDS.named, IMAGE_KINDS.pinned, IMAGE_KINDS.unpinned, (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not an event kind of images`);
    });
}

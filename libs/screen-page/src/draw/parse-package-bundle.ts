import { z } from 'zod';

const LENGTH_BYTES = 4;

export interface BundledFile {
  readonly path: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

// The files of a bundle, each a view of its bytes, or null for bytes that are no whole bundle.
export function parsePackageBundle(bundle: Uint8Array<ArrayBuffer>): readonly BundledFile[] | null {
  if (bundle.byteLength < LENGTH_BYTES) {
    return null;
  }

  const view = new DataView(bundle.buffer, bundle.byteOffset, bundle.byteLength);

  const start = LENGTH_BYTES + view.getUint32(0);
  const entries = parseList(bundle.subarray(LENGTH_BYTES, start));

  if (entries === null) {
    return null;
  }

  const files: BundledFile[] = [];
  let offset = start;

  for (const one of entries) {
    files.push({ path: one.path, bytes: bundle.subarray(offset, offset + one.bytes) });

    offset += one.bytes;
  }

  return offset === bundle.byteLength ? files : null;
}

const entry = z.object({ path: z.string(), bytes: z.int().min(0) });
const list = z.array(entry);

function parseList(head: Uint8Array): z.infer<typeof list> | null {
  try {
    return list.parse(JSON.parse(new TextDecoder().decode(head)));
  } catch {
    return null;
  }
}

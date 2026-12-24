import { z } from 'zod';

const LENGTH_BYTES = 4;
const entry = z.object({ path: z.string(), bytes: z.int() });
const list = z.array(entry);

// One file of a bundle that nixie wrote, or null when the bundle has none at the path.
export function readBundledFile(
  bundle: Uint8Array<ArrayBuffer>,
  path: string,
): Uint8Array<ArrayBuffer> | null {
  const view = new DataView(bundle.buffer, bundle.byteOffset, bundle.byteLength);

  const start = LENGTH_BYTES + view.getUint32(0);

  const head = new TextDecoder().decode(bundle.subarray(LENGTH_BYTES, start));

  let offset = start;

  for (const file of list.parse(JSON.parse(head))) {
    if (file.path === path) {
      return bundle.slice(offset, offset + file.bytes);
    }

    offset += file.bytes;
  }

  return null;
}

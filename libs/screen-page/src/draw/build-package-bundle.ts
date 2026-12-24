export interface PackageFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

const LENGTH_BYTES = 4;

// The files of a package as one: the length of the list, the list of paths and sizes as JSON, then
// each file's bytes in that order.
export function buildPackageBundle(files: readonly PackageFile[]): Uint8Array<ArrayBuffer> {
  const list = files.map((file) => ({ path: file.path, bytes: file.bytes.byteLength }));

  const head = new TextEncoder().encode(JSON.stringify(list));

  const size = files.reduce((sum, file) => sum + file.bytes.byteLength, LENGTH_BYTES);

  const bundle = new Uint8Array(size + head.byteLength);

  new DataView(bundle.buffer).setUint32(0, head.byteLength);

  bundle.set(head, LENGTH_BYTES);

  let offset = LENGTH_BYTES + head.byteLength;

  for (const file of files) {
    bundle.set(file.bytes, offset);

    offset += file.bytes.byteLength;
  }

  return bundle;
}

import { gunzipSync } from 'node:zlib';
import { PACKAGE_LIMITS } from '@heynixie/screen-page';
import type { PackageFile } from '@heynixie/screen-page';

export type ParsedPackage =
  | { readonly kind: 'files'; readonly files: readonly PackageFile[] }
  | { readonly kind: 'refused'; readonly reason: string };

const BLOCK_BYTES = 512;

// headers, padding and the end of the archive, beside the files' own bytes
const OVERHEAD_BYTES = 4 * 1024 * 1024;

// Unpacks the gzipped tar of an npm package into its files, with the package folder removed from
// each path. One bad entry, or too much in it, refuses the package.
export function parsePackageTarball(tarball: Uint8Array): ParsedPackage {
  const archive = unzip(tarball, PACKAGE_LIMITS.bytes + OVERHEAD_BYTES);

  if (archive === null) {
    return refuse('the tarball is not gzip, or it unpacks past the size limit');
  }

  const files = new Map<string, Uint8Array>();

  const state: { offset: number; total: number; name: string | null } = {
    offset: 0,
    total: 0,
    name: null,
  };

  while (state.offset + BLOCK_BYTES <= archive.byteLength) {
    const header = archive.subarray(state.offset, state.offset + BLOCK_BYTES);

    if (header.every((byte) => byte === 0)) {
      break;
    }

    const size = toOctal(header, 124, 12);

    if (size === null) {
      return refuse('the tarball holds an entry with no readable size');
    }

    const start = state.offset + BLOCK_BYTES;
    const end = start + size;

    if (end > archive.byteLength) {
      return refuse('the tarball ends inside an entry');
    }

    const body = archive.subarray(start, end);

    state.offset = start + Math.ceil(size / BLOCK_BYTES) * BLOCK_BYTES;

    const type = String.fromCodePoint(header[156] ?? 0);

    if (type === 'x' || type === 'L') {
      state.name = pickLongName(type, body);
      continue;
    }

    if (type === 'g') {
      continue;
    }

    if (type === '5') {
      const directory = checkDirectory(state.name ?? pickEntryName(header));

      state.name = null;

      if (directory.kind === 'refused') {
        return directory;
      }

      continue;
    }

    if (type !== '0' && type !== '\0') {
      return refuse('the tarball holds a link or another entry that is not a file');
    }

    const entryPath = state.name ?? pickEntryName(header);

    state.name = null;

    const relative = pickPackagePath(entryPath);

    if (relative.kind === 'refused') {
      return relative;
    }

    state.total += size;

    if (state.total > PACKAGE_LIMITS.bytes) {
      return refuse('the package unpacks past 5 MiB');
    }

    if (files.has(relative.path)) {
      return refuse(`the tarball holds ${relative.path} twice`);
    }

    if (files.size >= PACKAGE_LIMITS.files) {
      return refuse(`the package holds more than ${String(PACKAGE_LIMITS.files)} files`);
    }

    files.set(relative.path, new Uint8Array(body));
  }

  return {
    kind: 'files',
    files: [...files].map(([path, bytes]) => ({ path, bytes })),
  };
}

function unzip(tarball: Uint8Array, limitBytes: number): Uint8Array | null {
  try {
    return gunzipSync(tarball, { maxOutputLength: limitBytes });
  } catch {
    return null;
  }
}

function refuse(reason: string): ParsedPackage {
  return { kind: 'refused', reason };
}

function toOctal(header: Uint8Array, from: number, length: number): number | null {
  const text = new TextDecoder()
    .decode(header.subarray(from, from + length))
    .replaceAll('\0', '')
    .trim();

  if (text === '') {
    return 0;
  }

  return /^[0-7]+$/u.test(text) ? Number.parseInt(text, 8) : null;
}

// the path that a pax record or a GNU long-name entry gives the entry after it
function pickLongName(type: string, body: Uint8Array): string | null {
  const text = new TextDecoder().decode(body);

  if (type === 'L') {
    return text.replaceAll('\0', '');
  }

  return /(?:^|\n)\d+ path=(?<path>[^\n]*)\n/u.exec(text)?.groups?.['path'] ?? null;
}

// A directory entry holds no file, but one that lies outside the package folder refuses the whole
// archive as a file there does.
function checkDirectory(entryPath: string): { readonly kind: 'ok' } | ParsedPackage {
  const path = entryPath.endsWith('/') ? entryPath.slice(0, -1) : entryPath;

  if (path === 'package') {
    return { kind: 'ok' };
  }

  const relative = pickPackagePath(path);

  return relative.kind === 'refused' ? relative : { kind: 'ok' };
}

function pickPackagePath(
  entryPath: string,
):
  | { readonly kind: 'path'; readonly path: string }
  | { readonly kind: 'refused'; readonly reason: string } {
  const segments = entryPath.split('/');

  const isUnsafe =
    entryPath.startsWith('/') ||
    entryPath.includes('\\') ||
    entryPath.includes('\0') ||
    segments.some((segment) => segment === '..' || segment === '.' || segment === '');

  if (isUnsafe) {
    return { kind: 'refused', reason: `the tarball holds the path ${JSON.stringify(entryPath)}` };
  }

  const [folder, ...rest] = segments;

  if (folder !== 'package' || rest.length === 0) {
    return {
      kind: 'refused',
      reason: `the tarball holds ${JSON.stringify(entryPath)}, outside the package folder`,
    };
  }

  const path = rest.join('/');

  return path.length > PACKAGE_LIMITS.pathChars
    ? {
        kind: 'refused',
        reason: `the tarball holds a path of over ${String(PACKAGE_LIMITS.pathChars)} characters`,
      }
    : { kind: 'path', path };
}

// the ustar prefix and the name, which together are the path
function pickEntryName(header: Uint8Array): string {
  const prefix = toText(header, 345, 155);
  const name = toText(header, 0, 100);

  return prefix === '' ? name : `${prefix}/${name}`;
}

function toText(header: Uint8Array, from: number, length: number): string {
  const field = header.subarray(from, from + length);
  const end = field.indexOf(0);
  const text = end === -1 ? field : field.subarray(0, end);

  return new TextDecoder().decode(text);
}

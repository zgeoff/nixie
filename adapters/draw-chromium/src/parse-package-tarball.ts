import { gunzipSync } from 'node:zlib';
import { PACKAGE_LIMITS } from '@heynixie/screen-page';
import type { PackageFile, UnpackRefusal } from '@heynixie/screen-page';

interface RefusedPackage {
  readonly kind: 'refused';
  readonly reason: UnpackRefusal;
}

export type ParsedPackage =
  | { readonly kind: 'files'; readonly files: readonly PackageFile[] }
  | RefusedPackage;

const BLOCK_BYTES = 512;

// headers, padding and the end of the archive, beside the files' own bytes
const OVERHEAD_BYTES = 4 * 1024 * 1024;

// Unpacks the gzipped tar of an npm package into its files, with the package folder removed from
// each path. One bad entry, or too much in it, refuses the package.
export function parsePackageTarball(tarball: Uint8Array): ParsedPackage {
  const unzipped = unzip(tarball, PACKAGE_LIMITS.bytes + OVERHEAD_BYTES);

  if (unzipped.kind === 'refused') {
    return unzipped;
  }

  const archive = unzipped.archive;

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
    const start = state.offset + BLOCK_BYTES;

    if (size === null || start + size > archive.byteLength) {
      return refuse('not-a-tarball');
    }

    const body = archive.subarray(start, start + size);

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
      const isInside = isPackageFolder(state.name ?? pickEntryName(header));

      state.name = null;

      if (!isInside) {
        return refuse('odd-path');
      }

      continue;
    }

    if (type !== '0' && type !== '\0') {
      return refuse('odd-entry');
    }

    const path = pickPackagePath(state.name ?? pickEntryName(header));

    state.name = null;

    if (path === null) {
      return refuse('odd-path');
    }

    state.total += size;

    if (state.total > PACKAGE_LIMITS.bytes) {
      return refuse('too-big');
    }

    if (files.has(path)) {
      return refuse('repeated-path');
    }

    if (files.size >= PACKAGE_LIMITS.files) {
      return refuse('too-many-files');
    }

    files.set(path, new Uint8Array(body));
  }

  return {
    kind: 'files',
    files: [...files].map(([path, bytes]) => ({ path, bytes })),
  };
}

function unzip(
  tarball: Uint8Array,
  limitBytes: number,
): { readonly kind: 'unzipped'; readonly archive: Uint8Array } | RefusedPackage {
  try {
    return { kind: 'unzipped', archive: gunzipSync(tarball, { maxOutputLength: limitBytes }) };
  } catch (error) {
    const isPastLimit =
      error instanceof Error && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE';

    return isPastLimit ? refuse('too-big') : refuse('not-a-tarball');
  }
}

function refuse(reason: UnpackRefusal): RefusedPackage {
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
function isPackageFolder(entryPath: string): boolean {
  const path = entryPath.endsWith('/') ? entryPath.slice(0, -1) : entryPath;

  return path === 'package' || pickPackagePath(path) !== null;
}

// The path below the package folder, or null for one that leaves it or is too long.
function pickPackagePath(entryPath: string): string | null {
  const segments = entryPath.split('/');

  const isUnsafe =
    entryPath.startsWith('/') ||
    entryPath.includes('\\') ||
    entryPath.includes('\0') ||
    segments.some((segment) => segment === '..' || segment === '.' || segment === '');

  const [folder, ...rest] = segments;

  if (isUnsafe || folder !== 'package' || rest.length === 0) {
    return null;
  }

  const path = rest.join('/');

  return path.length > PACKAGE_LIMITS.pathChars ? null : path;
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

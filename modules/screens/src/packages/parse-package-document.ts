import { z } from 'zod';
import type { PackageSpec } from './parse-package-spec.ts';

const npmDocument = z.object({
  name: z.string(),
  version: z.string(),
  _npmUser: z.object({ name: z.string() }).optional(),
  dist: z.object({
    integrity: z.string().regex(/^sha512-[A-Za-z0-9+/]{86}==$/u),
    unpackedSize: z.int().nonnegative().optional(),
  }),
});

export interface PackageDocument {
  // the hash of its tarball, as sha512- and base64
  readonly integrity: string;
  readonly unpackedBytes: number | null;

  // who published the version, or null when the registry doesn't say
  readonly publisher: string | null;
}

const PUBLISHER_CHARS = 200;

// What the registry says of the version asked for, or null for a document of another one, or one with
// no sha512 hash.
export function parsePackageDocument(text: string, spec: PackageSpec): PackageDocument | null {
  const parsed = npmDocument.safeParse(parseJSON(text));

  if (!parsed.success || parsed.data.name !== spec.name || parsed.data.version !== spec.version) {
    return null;
  }

  const { _npmUser: publisher, ...document } = parsed.data;
  const dist = document.dist;

  return {
    integrity: dist.integrity,
    unpackedBytes: dist.unpackedSize ?? null,
    publisher: publisher?.name.slice(0, PUBLISHER_CHARS) ?? null,
  };
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

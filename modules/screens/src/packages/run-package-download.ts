import type { AttemptContext } from '@heynixie/kernel';
import {
  DRAW_GUEST,
  PACKAGE_LIMITS,
  buildPackageBundle,
  parsePackageBundle,
  unpackReply,
} from '@heynixie/screen-page';
import type { BundledFile, UnpackRefusal } from '@heynixie/screen-page';
import { match } from 'ts-pattern';
import { runGuest } from '../draw/run-guest.ts';
import type { DrawingParts } from '../draw/types.ts';
import { isValidPath } from '../project/is-valid-path.ts';
import type { ScreensScope } from '../types.ts';
import { buildRegistryURLs } from './build-registry-urls.ts';
import { parsePackageDocument } from './parse-package-document.ts';
import type { PackageSpec } from './parse-package-spec.ts';
import { readCappedBytes } from './read-capped-bytes.ts';

export type PackageDownload =
  | {
      readonly kind: 'downloaded';
      readonly publisher: string | null;
      readonly integrity: string;

      // the bytes of its files, unpacked
      readonly bytes: number;
      readonly paths: readonly string[];
      readonly bundle: Uint8Array<ArrayBuffer>;
    }
  | { readonly kind: 'missing' }
  | { readonly kind: 'too-big' }

  // the reason in nixie's own words, and none of the package's
  | { readonly kind: 'bad-package'; readonly reason: string }
  | { readonly kind: 'registry-unavailable' };

const DOCUMENT_BYTES = 2 * 1024 * 1024;

type Attempt = Pick<AttemptContext<ScreensScope>, 'network' | 'signal'>;

export interface DownloadParts {
  readonly drawing: Pick<DrawingParts, 'sandboxes' | 'clock'>;

  // the address of the registry
  readonly registry: string;
}

// Reads what the registry says of one version, takes its tarball, checks its hash, and has a sandbox
// unpack it. Nothing of the package runs.
export async function runPackageDownload(
  parts: DownloadParts,
  attempt: Attempt,
  spec: PackageSpec,
): Promise<PackageDownload> {
  const urls = buildRegistryURLs(parts.registry, spec);

  const documented = await attempt.network.fetch(urls.document, {
    maxBytes: DOCUMENT_BYTES,
    signal: attempt.signal,
  });

  const text = await documented.text();

  if (documented.status === 404) {
    return { kind: 'missing' };
  }

  const document = documented.status === 200 ? parsePackageDocument(text, spec) : null;

  if (document === null) {
    return { kind: 'registry-unavailable' };
  }

  if ((document.unpackedBytes ?? 0) > PACKAGE_LIMITS.bytes) {
    return { kind: 'too-big' };
  }

  const reply = await attempt.network.fetch(urls.tarball, { signal: attempt.signal });

  if (reply.status !== 200) {
    await reply.body?.cancel();

    return { kind: 'registry-unavailable' };
  }

  // A tarball is smaller than its files, so a larger one holds too much.
  const tarball = await readCappedBytes(reply, PACKAGE_LIMITS.bytes);

  if (tarball === null) {
    return { kind: 'too-big' };
  }

  const sum = new Bun.CryptoHasher('sha512').update(tarball).digest('base64');

  if (`sha512-${sum}` !== document.integrity) {
    return { kind: 'bad-package', reason: 'its hash is not the one that the registry lists' };
  }

  const unpacked = await runUnpack(parts.drawing, tarball, attempt.signal);

  return unpacked.kind === 'unpacked'
    ? {
        kind: 'downloaded',
        publisher: document.publisher,
        integrity: document.integrity,
        ...pickFacts(unpacked.files),
      }
    : unpacked;
}

type Refused = Extract<PackageDownload, { readonly kind: 'bad-package' | 'too-big' }>;

type Unpacked = { readonly kind: 'unpacked'; readonly files: readonly BundledFile[] } | Refused;

async function runUnpack(
  drawing: DownloadParts['drawing'],
  tarball: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
): Promise<Unpacked> {
  const run = await runGuest(
    drawing,
    {
      command: 'unpack',
      files: [{ path: DRAW_GUEST.tarball, content: tarball }],
      reply: unpackReply,
      pickOutput: (reply) => (reply.kind === 'unpacked' ? DRAW_GUEST.bundle : null),
    },
    signal,
  );

  if (run.kind === 'failed') {
    return { kind: 'bad-package', reason: 'the sandbox did not unpack it' };
  }

  if (run.reply.kind === 'refused') {
    return toRefused(run.reply.reason);
  }

  const files = run.output === null ? null : parsePackageBundle(run.output);

  return files !== null && isWithinLimits(files)
    ? { kind: 'unpacked', files }
    : { kind: 'bad-package', reason: 'the sandbox gave back no files that nixie takes' };
}

function toRefused(refusal: UnpackRefusal): Refused {
  if (refusal === 'too-big') {
    return { kind: 'too-big' };
  }

  const reason = match(refusal)
    .with('too-many-files', () => `it holds more than ${String(PACKAGE_LIMITS.files)} files`)
    .with('not-a-tarball', () => 'its tarball does not open')
    .with('odd-entry', () => 'it holds a link, or another entry that is no file')
    .with('odd-path', () => 'a file of it has a path that is too long or leaves it')
    .with('repeated-path', () => 'it holds two files at one path')
    .exhaustive();

  return { kind: 'bad-package', reason };
}

// The sandbox read what a stranger wrote, so nixie checks what comes back.
function isWithinLimits(files: readonly BundledFile[]): boolean {
  const paths = new Set(files.map((file) => file.path));

  return (
    paths.size === files.length &&
    files.length <= PACKAGE_LIMITS.files &&
    files.every((file) => file.path.length <= PACKAGE_LIMITS.pathChars && isValidPath(file.path)) &&
    sumBytes(files) <= PACKAGE_LIMITS.bytes
  );
}

function sumBytes(files: readonly BundledFile[]): number {
  return files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
}

function pickFacts(files: readonly BundledFile[]) {
  return {
    bytes: sumBytes(files),
    paths: files.map((file) => file.path).toSorted(),
    bundle: buildPackageBundle(files),
  };
}

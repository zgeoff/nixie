import type { AttemptContext } from '@heynixie/kernel';
import {
  DRAW_GUEST,
  PACKAGE_LIMITS,
  buildPackageBundle,
  parsePackageBundle,
  unpackReply,
} from '@heynixie/screen-page';
import type { BundledFile } from '@heynixie/screen-page';
import { runGuest } from '../draw/run-guest.ts';
import type { DrawingParts } from '../draw/types.ts';
import { isValidPath } from '../project/is-valid-path.ts';
import type { ScreensScope } from '../types.ts';
import { buildRegistryURLs } from './build-registry-urls.ts';
import { parsePackageDocument } from './parse-package-document.ts';
import type { PackageSpec } from './parse-package-spec.ts';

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
  | { readonly kind: 'bad-package'; readonly reason: string }
  | { readonly kind: 'registry-unavailable' };

const DOCUMENT_BYTES = 2 * 1024 * 1024;

type Attempt = Pick<AttemptContext<ScreensScope>, 'network' | 'signal'>;

// Reads what the registry says of one version, takes its tarball, checks its hash, and has a sandbox
// unpack it. Nothing of the package runs.
export async function runPackageDownload(
  drawing: Pick<DrawingParts, 'sandboxes' | 'clock'>,
  attempt: Attempt,
  spec: PackageSpec,
): Promise<PackageDownload> {
  const urls = buildRegistryURLs(spec);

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

  // A tarball is smaller than its files, so a larger one holds too much.
  const reply = await attempt.network.fetch(urls.tarball, {
    maxBytes: PACKAGE_LIMITS.bytes,
    signal: attempt.signal,
  });

  if (reply.status !== 200) {
    await reply.body?.cancel();

    return { kind: 'registry-unavailable' };
  }

  const body = await reply.arrayBuffer();

  const tarball = new Uint8Array(body);
  const sum = new Bun.CryptoHasher('sha512').update(tarball).digest('base64');

  if (`sha512-${sum}` !== document.integrity) {
    return { kind: 'bad-package', reason: 'its hash is not the one that the registry lists' };
  }

  const unpacked = await runUnpack(drawing, tarball, attempt.signal);

  return unpacked.kind === 'unpacked'
    ? {
        kind: 'downloaded',
        publisher: document.publisher,
        integrity: document.integrity,
        ...pickFacts(unpacked.files),
      }
    : unpacked;
}

type Unpacked =
  | { readonly kind: 'unpacked'; readonly files: readonly BundledFile[] }
  | { readonly kind: 'bad-package'; readonly reason: string };

async function runUnpack(
  drawing: Pick<DrawingParts, 'sandboxes' | 'clock'>,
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
    return { kind: 'bad-package', reason: run.reply.reason };
  }

  const files = run.output === null ? null : parsePackageBundle(run.output);

  return files !== null && isWithinLimits(files)
    ? { kind: 'unpacked', files }
    : { kind: 'bad-package', reason: 'the sandbox gave back no files that nixie takes' };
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

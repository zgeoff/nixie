import { done, field, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { PACKAGE_KIND, PACKAGE_TYPE } from '../constants.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';
import { buildPackageDigest } from './build-package-digest.ts';
import type { PackageSpec } from './parse-package-spec.ts';
import { readPackages } from './read-packages.ts';
import type { PackageDownload } from './run-package-download.ts';

const LISTED_PATHS = 200;
const paths = z.array(field.outsideText());

export const addedPackage = z.object({
  publisher: field.outsideText().nullable(),
  bytes: z.int(),
  sha512: z.string(),

  // the first 200
  paths,
  fileCount: z.int(),
});

type Downloaded = Extract<PackageDownload, { readonly kind: 'downloaded' }>;

// What one try at a package came to, with its files staged.
export type SentPackage =
  | Exclude<PackageDownload, Downloaded>
  | (Omit<Downloaded, 'bundle'> & { readonly staged: string });

// Keeps a package that was downloaded, unless another try kept it meanwhile.
export async function writePackage(
  tx: ScreensWrite,
  parts: Pick<ScreensParts, 'files'>,
  spec: PackageSpec,
  got: SentPackage,
) {
  if (got.kind !== 'downloaded') {
    return refuse(got);
  }

  const text = `${spec.name}@${spec.version}`;

  const held = await readPackages(tx, [text]);

  if (held.has(text)) {
    return refuse({ kind: 'already-added' });
  }

  const added = tx.newSubject(PACKAGE_TYPE);

  const file = await parts.files.save(
    tx.wired,
    { staged: got.staged },
    { copies: [added], isListed: false },
  );

  await tx.append({
    kind: PACKAGE_KIND,
    subject: added,

    // what the registry says of it, and nothing of yours
    copies: [],
    clear: {
      fileID: file.id,
      digest: buildPackageDigest(tx, text),
      bytes: got.bytes,
      sha512: got.integrity,
      paths: [...got.paths],
    },
    payload: { name: spec.name, version: spec.version, publisher: got.publisher },
  });

  return done({
    publisher: got.publisher,
    bytes: got.bytes,
    sha512: got.integrity,
    paths: got.paths.slice(0, LISTED_PATHS),
    fileCount: got.paths.length,
  });
}

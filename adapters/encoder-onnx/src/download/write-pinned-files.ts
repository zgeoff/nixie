import { mkdir, rename } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize } from 'node:path';

// Downloads each file the list pins into outDir, and refuses a file whose SHA-256 differs from the
// list, so a build never ships a model the repo did not record. A file already in place with the
// pinned SHA-256 downloads again never.
export async function writePinnedFiles(listText: string, outDir: string): Promise<string[]> {
  const written: string[] = [];

  for (const file of parsePinnedDownloads(listText)) {
    const path = await writePinnedFile(file, outDir);

    written.push(path);
  }

  return written;
}

interface PinnedDownload {
  readonly path: string;
  readonly url: string;
  readonly sha256: string;
}

function parsePinnedDownloads(text: string): PinnedDownload[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => {
      const [path, url, sha256, ...rest] = line.split(/\s+/u);

      if (
        path === undefined ||
        url === undefined ||
        sha256 === undefined ||
        rest.length > 0 ||
        !/^[0-9a-f]{64}$/u.test(sha256) ||
        isAbsolute(path) ||
        normalize(path).split('/').includes('..')
      ) {
        throw new Error(`the pinned file list holds a line that is not "path url sha256": ${line}`);
      }

      return { path, url, sha256 };
    });
}

async function writePinnedFile(file: PinnedDownload, outDir: string): Promise<string> {
  const target = join(outDir, file.path);
  const existing = Bun.file(target);

  const isInPlace = await probePinnedFile(existing, file.sha256);

  if (!isInPlace) {
    const bytes = await readCheckedFile(file);

    // A rename puts the whole file in place at once, so a stopped download leaves no partial file
    // under the pinned name.
    await mkdir(dirname(target), { recursive: true });

    await Bun.write(`${target}.part`, bytes);

    await rename(`${target}.part`, target);
  }

  return target;
}

async function probePinnedFile(existing: Bun.BunFile, sha256: string): Promise<boolean> {
  const exists = await existing.exists();

  if (!exists) {
    return false;
  }

  const bytes = await existing.bytes();

  return buildSHA256(bytes) === sha256;
}

function buildSHA256(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}

async function readCheckedFile(file: PinnedDownload): Promise<Uint8Array> {
  const response = await fetch(file.url);

  if (!response.ok) {
    throw new Error(`${file.url} answered HTTP ${String(response.status)}`);
  }

  const bytes = await response.bytes();

  const actual = buildSHA256(bytes);

  if (actual !== file.sha256) {
    throw new Error(`${file.path} has SHA-256 ${actual}, not the pinned ${file.sha256}`);
  }

  return bytes;
}

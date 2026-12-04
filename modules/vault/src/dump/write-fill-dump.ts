import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SecretGuard } from '@heynixie/connectors/computer';
import type { PageDump } from '@heynixie/wire/computer';
import type { VaultContext } from '../types';
import { getFillDumpFolder } from './get-fill-dump-folder';

export interface DumpSecrets {
  // the vault's guard, which dots out each secret that an entry holds
  readonly guard: SecretGuard;

  // secrets that no entry holds, such as a password that a rotate made and the site refused
  readonly extra: readonly string[];
}

// Writes the guest's page dump as a zstd-compressed tar and returns its name. Every text file goes
// through the redaction pass first, and the newest `dumps_kept` dumps stay.
export async function writeFillDump(
  context: VaultContext,
  dump: PageDump,
  secrets: DumpSecrets,
): Promise<string> {
  const archive: Record<string, string | Uint8Array> = {};

  for (const file of dump.files) {
    const bytes = Buffer.from(file.base64, 'base64');

    archive[file.name] = file.name.endsWith('.png')
      ? new Uint8Array(bytes)
      : await redactText(secrets, bytes.toString('utf8'));
  }

  const archived = new Bun.Archive(archive);

  const tar = await archived.bytes();

  const folder = getFillDumpFolder(context);
  const name = `${crypto.randomUUID()}.tar.zst`;

  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, name), Bun.zstdCompressSync(tar));
  await removeOldDumps(context);

  return name;
}

const dots = '••••••••';

async function redactText(secrets: DumpSecrets, text: string): Promise<string> {
  const redacted = await secrets.guard.redactResult({ text });

  const guarded = typeof redacted['text'] === 'string' ? redacted['text'] : text;

  return secrets.extra
    .filter((secret) => secret !== '')
    .toSorted((left, right) => right.length - left.length)
    .reduce((current, secret) => current.replaceAll(secret, dots), guarded);
}

async function removeOldDumps(context: VaultContext): Promise<void> {
  const folder = getFillDumpFolder(context);

  const names = await readdir(folder);
  const dumps = await Promise.all(names.map((name) => readModifiedTime(folder, name)));

  const old = dumps
    .toSorted((left, right) => right.modifiedMs - left.modifiedMs)
    .slice(context.settings.dumpsKept);

  await Promise.all(old.map((dump) => rm(join(folder, dump.name), { force: true })));
}

async function readModifiedTime(folder: string, name: string) {
  const stats = await stat(join(folder, name));

  return { name, modifiedMs: stats.mtimeMs };
}

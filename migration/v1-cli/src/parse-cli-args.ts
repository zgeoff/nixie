import { parseArgs } from 'node:util';
import type { ImportOptions, ImportSettings } from '@heynixie/v1-import';

export type ParsedCLIArgs =
  | {
      readonly kind: 'valid';
      readonly options: ImportOptions;
      readonly settings: ImportSettings;
    }
  | { readonly kind: 'invalid'; readonly issue: string }
  | { readonly kind: 'refused'; readonly code: string; readonly detail: string };

export const usage =
  'usage: nixie-v1-import --source <stopped v1 data dir> --key-file <v1 deployment key> --fingerprint <sha256sum of nixie.db and keys.db> --target <new v2 data file> --target-key-file <v2 root key> [--v1-config <the config.yaml v1 last started with, so the import converts its models>]; set NIXIE_DEFINITIONS_DIR to the definitions folder v1 last read, if it read one, so the import converts it once, and set NIXIE_OWNER_ZONE to the zone nixie start runs with when a v1 task schedule runs in the zone of the owner, which the import refuses without it; leave NIXIE_FILES_DIR unset, because the import keeps file bytes in the data file';

export function parseCLIArgs(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): ParsedCLIArgs {
  let values: Record<string, string | boolean | undefined>;

  try {
    values = parseArgs({
      args: [...args],
      options: {
        source: { type: 'string' },
        'key-file': { type: 'string' },
        fingerprint: { type: 'string' },
        target: { type: 'string' },
        'target-key-file': { type: 'string' },
        'v1-config': { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch {
    // The parser's own message repeats the argument, which may be a key pasted by mistake.
    return { kind: 'invalid', issue: 'the arguments hold an unknown option or a stray value' };
  }

  const source = values['source'];
  const fingerprint = values['fingerprint'];
  const target = values['target'];
  const keyFile = values['key-file'];
  const targetKeyFile = values['target-key-file'];
  const v1ConfigFile = values['v1-config'];

  if (
    typeof source !== 'string' ||
    typeof keyFile !== 'string' ||
    typeof fingerprint !== 'string' ||
    typeof target !== 'string' ||
    typeof targetKeyFile !== 'string' ||
    [source, keyFile, fingerprint, target, targetKeyFile].includes('')
  ) {
    return { kind: 'invalid', issue: 'every option is required, with a value' };
  }

  if (v1ConfigFile === '' || typeof v1ConfigFile === 'boolean') {
    return { kind: 'invalid', issue: '--v1-config needs the path of a config.yaml' };
  }

  const definitionsDir = env['NIXIE_DEFINITIONS_DIR'];

  // An empty value means unset, as nixie start reads it.
  const ownerZone = env['NIXIE_OWNER_ZONE'] === '' ? undefined : env['NIXIE_OWNER_ZONE'];

  if (ownerZone !== undefined && !isTimeZone(ownerZone)) {
    return {
      kind: 'invalid',
      issue: 'NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
    };
  }

  // The import keeps file bytes in the data file, and nixie start reads them from the folder
  // instead when this is set, so each imported file would read as missing.
  const filesDir = env['NIXIE_FILES_DIR'];

  if (filesDir !== undefined && filesDir !== '') {
    return {
      kind: 'refused',
      code: 'files-dir-set',
      detail:
        "NIXIE_FILES_DIR is set, and the import keeps each imported file's bytes in the data file, where a nixie start with NIXIE_FILES_DIR set does not read them; run the import without NIXIE_FILES_DIR until the import supports a files folder",
    };
  }

  return {
    kind: 'valid',
    settings: {
      sourceDir: source,
      ownerZone: ownerZone ?? null,
      definitionsDir: definitionsDir === undefined || definitionsDir === '' ? null : definitionsDir,
      v1ConfigFile: v1ConfigFile ?? null,
    },
    options: {
      sourceDir: source,
      keyFile,
      fingerprintFile: fingerprint,
      targetPath: target,
      targetKeyFile,
    },
  };
}

function isTimeZone(zone: string): boolean {
  try {
    // Throws a RangeError for a name that is no IANA zone.
    new Intl.DateTimeFormat('en', { timeZone: zone }).format(0);

    return true;
  } catch {
    return false;
  }
}

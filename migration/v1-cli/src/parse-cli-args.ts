import { parseArgs } from 'node:util';
import { isTimeZone } from '@heynixie/tasks';
import type { ImportOptions } from '@heynixie/v1-import';

export type ParsedCLIArgs =
  | {
      readonly kind: 'valid';
      readonly options: ImportOptions;
      readonly ownerZone: string | null;

      // A folder that doesn't exist yet, for the candidate rules file, or null.
      readonly rulesOut: string | null;
    }
  | { readonly kind: 'invalid'; readonly issue: string };

export const usage =
  'usage: nixie-v1-import --source <stopped v1 data dir> --key-file <v1 deployment key> --fingerprint <sha256sum of nixie.db and keys.db> --target <new v2 data file> --target-key-file <v2 root key> [--rules-out <new folder for the v1 rules, written as a candidate rules file>]; set NIXIE_DEFINITIONS_DIR to the definitions folder v1 last read, if it read one, and set NIXIE_OWNER_ZONE to the zone nixie start runs with when a v1 task schedule runs in the zone of the owner, which the import refuses without it';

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
        'rules-out': { type: 'string' },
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
  const rulesOut = values['rules-out'];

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

  if (rulesOut === '' || typeof rulesOut === 'boolean') {
    return { kind: 'invalid', issue: '--rules-out needs a folder' };
  }

  // An empty value means unset, as nixie start reads it.
  const ownerZone = env['NIXIE_OWNER_ZONE'] === '' ? undefined : env['NIXIE_OWNER_ZONE'];

  if (ownerZone !== undefined && !isTimeZone(ownerZone)) {
    return {
      kind: 'invalid',
      issue: 'NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
    };
  }

  return {
    kind: 'valid',
    ownerZone: ownerZone ?? null,
    rulesOut: rulesOut ?? null,
    options: {
      sourceDir: source,
      keyFile,
      fingerprintFile: fingerprint,
      targetPath: target,
      targetKeyFile,
    },
  };
}

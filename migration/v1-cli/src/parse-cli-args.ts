import { parseArgs } from 'node:util';
import type { ImportOptions } from '@heynixie/v1-import';

export type ParsedCLIArgs =
  | { readonly kind: 'valid'; readonly options: ImportOptions }
  | { readonly kind: 'invalid'; readonly issue: string };

export const usage =
  'usage: nixie-v1-import --source <stopped v1 data dir> --key-file <v1 deployment key> --fingerprint <sha256sum of nixie.db and keys.db> --target <new v2 data file> --target-key-file <v2 root key>';

export function parseCLIArgs(args: readonly string[]): ParsedCLIArgs {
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

  return {
    kind: 'valid',
    options: {
      sourceDir: source,
      keyFile,
      fingerprintFile: fingerprint,
      targetPath: target,
      targetKeyFile,
    },
  };
}

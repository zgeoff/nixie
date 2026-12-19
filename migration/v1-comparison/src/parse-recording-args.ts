export type RecordingArgs =
  | { readonly kind: 'valid'; readonly checkout: string; readonly isCheck: boolean }
  | { readonly kind: 'invalid'; readonly message: string };

const USAGE = 'Usage: bun run comparison:record-v1 <v1-checkout> [--check]';

// Reads the record command's arguments: the path of a v1 checkout, and --check to compare only.
export function parseRecordingArgs(args: readonly string[]): RecordingArgs {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const paths = args.filter((arg) => !arg.startsWith('--'));
  const unknown = flags.filter((flag) => flag !== '--check');

  if (unknown.length > 0) {
    return { kind: 'invalid', message: `Unknown option ${unknown.join(', ')}. ${USAGE}` };
  }

  const [checkout, ...extra] = paths;

  if (checkout === undefined || extra.length > 0) {
    return { kind: 'invalid', message: `Name one v1 checkout. ${USAGE}` };
  }

  return { kind: 'valid', checkout, isCheck: flags.includes('--check') };
}

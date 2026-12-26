import { basename, dirname, join } from 'node:path';
import type { GuestAsk } from '@heynixie/computer-wire';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import type { WriteDownload, WrittenDownload } from '../browser/download-from-control.ts';
import { buildProxyEnv } from './build-proxy-env.ts';
import type { NamespaceBridge } from './build-unshare-argv.ts';
import { BRIDGE_PORT, buildNamespacedArgv } from './build-unshare-argv.ts';
import { readAccountFile } from './read-account-file.ts';
import { resolveFilesPath } from './resolve-files-path.ts';
import { runShellCommand } from './run-shell-command.ts';
import type { TerminalAccount } from './terminal-account.ts';

export type ShellAsk = Extract<
  GuestAsk,
  { kind: 'discard-download' | 'read-file' | 'run' | 'write-file' }
>;

export interface ShellAnswererOptions {
  // the desktop's folder, which `~/files` names
  readonly root: string;
  readonly baseEnv: Readonly<Record<string, string>>;

  // The account the files are read and written as, so a link planted in the folder never reaches
  // more than the terminal's user can.
  readonly account: TerminalAccount;
  readonly bridge: NamespaceBridge;
  readonly clock: Clock;
}

export interface ShellAnswerer {
  readonly answer: (ask: ShellAsk, signal: AbortSignal) => Promise<TabReply>;

  // Saves a file in place of any that has its name, and gives its path in the folder.
  readonly writeDownload: WriteDownload;
}

// Answers each ask about a command or a file. A command reaches the network through the proxy alone.
export function makeShellAnswerer(options: ShellAnswererOptions): ShellAnswerer {
  return {
    answer: (ask, signal) =>
      match(ask)
        .with({ kind: 'run' }, (run) =>
          runShellCommand({
            argv: buildNamespacedArgv(options.account, options.bridge, [
              'bash',

              // an earlier command could write a start-up file, and no card would show what it adds
              '--noprofile',
              '--norc',
              '-c',
              run.command,
            ]),
            cwd: options.root,
            env: buildProxyEnv(options.baseEnv, `http://127.0.0.1:${String(BRIDGE_PORT)}`),
            timeLimitMs: run.timeLimitMs,
            maxOutputBytes: run.maxOutputBytes,
            clock: options.clock,
            signal,
          }),
        )
        .with({ kind: 'read-file' }, (read) => readFilesFile(options, read.path, read.maxBytes))
        .with({ kind: 'write-file' }, (write) => writeFilesFile(options, write.path, write.text))
        .with({ kind: 'discard-download' }, (discard) => removeDownload(options, discard.path))
        .exhaustive(),
    writeDownload: (name, bytes) => writeDownload(options, name, bytes),
  };
}

async function readFilesFile(
  options: ShellAnswererOptions,
  path: string,
  maxBytes: number,
): Promise<TabReply> {
  const resolved = await resolveFilesPath(options.root, path);

  if (resolved === null) {
    return buildStop('outside');
  }

  const content = await readAccountFile(options.account, resolved, maxBytes);

  return typeof content === 'string'
    ? buildStop(content)
    : { kind: 'file', base64: Buffer.from(content).toString('base64') };
}

const WRITE_SCRIPT = 'mkdir -p "$(dirname "$1")" && cat > "$1"';

async function writeFilesFile(
  options: ShellAnswererOptions,
  path: string,
  text: string,
): Promise<TabReply> {
  const resolved = await resolveFilesPath(options.root, path);
  const root = await resolveFilesPath(options.root, '.');

  if (resolved === null || resolved === root) {
    return buildStop('outside');
  }

  const outcome = await writeAsAccount(options, WRITE_SCRIPT, resolved, Buffer.from(text));

  return outcome === 'written' ? { kind: 'done' } : buildStop(outcome, { mayHaveActed: true });
}

async function writeAsAccount(
  options: ShellAnswererOptions,
  script: string,
  path: string,
  bytes: Uint8Array,
): Promise<'disk-full' | 'failed' | 'written'> {
  const write = Bun.spawn(options.account.wrap(['sh', '-c', script, 'sh', path]), {
    env: options.baseEnv,
    stdin: bytes,
    stdout: 'ignore',
    stderr: 'pipe',
  });

  const [stderr, exitCode] = await Promise.all([new Response(write.stderr).text(), write.exited]);

  if (exitCode === 0) {
    return 'written';
  }

  return stderr.includes('No space left') ? 'disk-full' : 'failed';
}

// Removes one file straight in the folder of the downloads.
async function removeDownload(options: ShellAnswererOptions, path: string): Promise<TabReply> {
  const folder = await resolveFilesPath(options.root, 'downloads');

  if (folder === null || dirname(path) !== 'downloads') {
    return buildStop('outside');
  }

  const script = 'rm -f "$1"';
  const target = join(folder, basename(path));

  const outcome = await writeAsAccount(options, script, target, new Uint8Array());

  return outcome === 'written' ? { kind: 'done' } : buildStop('failed');
}

// The file is whole before it takes the name, so a write that fails leaves an earlier one as it was.
// The move replaces a link itself, and never what it names.
const REPLACE_SCRIPT = `
  mkdir -p "$(dirname "$1")" &&
  part=$(mktemp "$(dirname "$1")/.part-XXXXXX") || exit 1
  trap 'rm -f "$part"' EXIT
  cat > "$part" && chmod 644 "$part" && mv -fT "$part" "$1"
`;

async function writeDownload(
  options: ShellAnswererOptions,
  name: string,
  bytes: Uint8Array,
): Promise<WrittenDownload> {
  const folder = await resolveFilesPath(options.root, 'downloads');

  if (folder === null) {
    return { kind: 'failed', reason: 'failed' };
  }

  const outcome = await writeAsAccount(options, REPLACE_SCRIPT, join(folder, name), bytes);

  return outcome === 'written'
    ? { kind: 'written', path: `downloads/${name}` }
    : { kind: 'failed', reason: outcome };
}

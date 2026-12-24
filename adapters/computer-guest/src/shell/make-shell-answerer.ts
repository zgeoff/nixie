import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import type { GuestAsk } from '@heynixie/computer-wire';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import { buildProxyEnv } from './build-proxy-env.ts';
import type { NamespaceBridge } from './build-unshare-argv.ts';
import { BRIDGE_PORT, buildNamespacedArgv } from './build-unshare-argv.ts';
import { resolveFilesPath } from './resolve-files-path.ts';
import { runShellCommand } from './run-shell-command.ts';
import type { TerminalAccount } from './terminal-account.ts';

export type ShellAsk = Extract<GuestAsk, { kind: 'run' | 'read-file' | 'write-file' }>;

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

  // Saves a file under a name that no file has yet, and gives its path in the folder.
  readonly writeDownload: (name: string, bytes: Uint8Array) => Promise<string>;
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
              '-lc',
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

  const info = await stat(resolved).catch(() => null);

  if (info === null || !info.isFile()) {
    return buildStop('missing');
  }

  if (info.size > maxBytes) {
    return buildStop('too-large');
  }

  // the account reads the file itself, and a file that grew meanwhile is read no further
  const read = Bun.spawn(
    options.account.wrap(['head', '-c', String(maxBytes + 1), '--', resolved]),
    { env: options.baseEnv, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
  );

  const content = await new Response(read.stdout).arrayBuffer();

  const exitCode = await read.exited;

  if (exitCode !== 0) {
    return buildStop('missing');
  }

  return content.byteLength > maxBytes
    ? buildStop('too-large')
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

  const exitCode = await writeAsAccount(options, WRITE_SCRIPT, resolved, Buffer.from(text));

  return exitCode === 0 ? { kind: 'done' } : buildStop('failed', { mayHaveActed: true });
}

function writeAsAccount(
  options: ShellAnswererOptions,
  script: string,
  path: string,
  bytes: Uint8Array,
): Promise<number> {
  const write = Bun.spawn(options.account.wrap(['sh', '-c', script, 'sh', path]), {
    env: options.baseEnv,
    stdin: bytes,
    stdout: 'ignore',
    stderr: 'ignore',
  });

  return write.exited;
}

// With -C the shell writes no file that is there already, not even through a link.
const NEW_FILE_SCRIPT = 'mkdir -p "$(dirname "$1")" && set -C && cat > "$1"';
const NAME_LIMIT = 50;

async function writeDownload(
  options: ShellAnswererOptions,
  name: string,
  bytes: Uint8Array,
): Promise<string> {
  const ending = extname(name);
  const stem = name.slice(0, name.length - ending.length);

  for (let number = 1; number <= NAME_LIMIT; number += 1) {
    const path = `downloads/${number === 1 ? name : `${stem}-${String(number)}${ending}`}`;

    const resolved = await resolveFilesPath(options.root, path);

    if (resolved === null) {
      break;
    }

    const isTaken = await stat(resolved)
      .then(() => true)
      .catch(() => false);

    if (isTaken) {
      continue;
    }

    const exitCode = await writeAsAccount(options, NEW_FILE_SCRIPT, resolved, bytes);

    if (exitCode === 0) {
      return path;
    }
  }

  throw new Error('the download could not be saved');
}

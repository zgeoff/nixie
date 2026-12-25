import type { TerminalAccount } from './terminal-account.ts';

export interface NamespaceBridge {
  // the program that runs a command inside its network namespace
  readonly script: string;

  // the unix socket that leads to the proxy, the one way out of the namespace
  readonly socketPath: string;
}

// What a command reads from the bridge's standard input: nothing, as for a run, or the terminal that
// the terminal app gives its shell.
export type BridgeStdin = 'closed' | 'inherit';

// the loopback port of the bridge, which only the command's own namespace holds
export const BRIDGE_PORT = 3128;

// A command runs in a network namespace that holds a loopback and nothing else, so a raw socket or
// `--noproxy` finds no route out, and no way to the browser's own port or the display.
export function buildNamespacedArgv(
  account: TerminalAccount,
  bridge: NamespaceBridge,
  argv: readonly string[],
): string[] {
  return account.wrap(buildUnshareArgv(bridge, argv, 'closed'));
}

// Brings the loopback up while it may, then puts the command in a second user and mount namespace,
// where the kernel locks each mount of the first. So a command, which is root there, can't take its
// own /proc away and see the sandbox's under it. No process stays behind in the first one.
const LOCK_SCRIPT = 'ip link set lo up && exec unshare --user --map-root-user --mount "$@"';

// The same command for a process that already runs as the terminal's user, such as the shell that
// the terminal app starts. The command gets a /proc of its own, because the guest's lists the
// display and the browser. unshare ends the namespace when it is killed.
export function buildUnshareArgv(
  bridge: NamespaceBridge,
  argv: readonly string[],
  stdin: BridgeStdin,
): string[] {
  return [
    'unshare',
    '--user',
    '--map-root-user',
    '--net',
    '--pid',
    '--mount',
    '--mount-proc',
    '--fork',
    '--kill-child',
    'sh',
    '-c',
    LOCK_SCRIPT,
    'sh',
    process.execPath,

    // Bun reads .env and bunfig.toml from the folder that a command starts in, which holds what
    // earlier commands wrote
    '--no-env-file',
    '--config=/dev/null',
    bridge.script,
    bridge.socketPath,
    String(BRIDGE_PORT),
    stdin,
    ...argv,
  ];
}

import type { TerminalAccount } from '../shell/terminal-account';
import type { DesktopAccount } from './constants';
import {
  display,
  displayHeight,
  displayWidth,
  screenAccount,
  terminalLogPath,
  vncSocketPath,
} from './constants';

export interface DesktopProcess {
  readonly name: string;
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd?: string;

  // a process that the guest starts again when it exits
  readonly isSupervised: boolean;

  // Where the process's stderr goes. Only the display writes to the guest's own stderr, which nixie
  // logs when the guest ends with no reply. The windows of the terminal and the browser can write
  // page text to theirs, so those processes never share the guest's.
  readonly stderr: 'inherit' | 'ignore';
}

export interface DesktopProcessOptions {
  readonly terminal: TerminalAccount;

  // the terminal's shell, already inside its own network namespace
  readonly terminalShellArgv: readonly string[];
  readonly terminalEnv: Readonly<Record<string, string>>;
  readonly filesFolder: string;
}

// The processes of the virtual desktop: the display, a window manager, the terminal and a VNC server.
// The display listens on an abstract socket alone, and the VNC server on a Unix socket alone, with
// the primary selection off and no clipboard set from a viewer.
export function buildDesktopProcesses(options: DesktopProcessOptions): readonly DesktopProcess[] {
  const screenEnv = { DISPLAY: display, HOME: screenAccount.home };

  return [
    {
      name: 'display',
      argv: toAccountArgv(screenAccount, [
        'Xvfb',
        display,
        '-screen',
        '0',
        `${String(displayWidth)}x${String(displayHeight)}x24`,
        '-nolisten',
        'tcp',
        '-nolisten',
        'unix',
        '-ac',
        '-noreset',
      ]),
      env: screenEnv,
      isSupervised: false,
      stderr: 'inherit',
    },
    {
      name: 'window-manager',
      argv: toAccountArgv(screenAccount, ['openbox']),
      env: screenEnv,
      isSupervised: true,
      stderr: 'ignore',
    },
    {
      name: 'vnc',
      argv: toAccountArgv(screenAccount, [
        'x11vnc',
        '-display',
        display,

        // -localhost would allow only 127.0.0.1, and x11vnc names a client of its Unix socket localhost
        '-unixsock',
        vncSocketPath,

        // x11vnc takes port 0 as the default, 5900, unless the IPv6 port is off as well
        '-rfbport',
        '0',
        '-rfbportv6',
        '-1',
        '-nopw',

        // x11vnc takes remote control commands from X properties, and Chromium is an X client
        '-noremote',
        '-novncconnect',
        '-forever',
        '-shared',
        '-noprimary',
        '-nosetprimary',

        // a viewer types a paste as keys, so no viewer sets the desktop's clipboard
        '-nosetclipboard',
        '-quiet',
      ]),
      env: screenEnv,
      isSupervised: true,
      stderr: 'ignore',
    },
    {
      name: 'terminal',
      argv: options.terminal.wrap([
        'xterm',
        '-l',
        '-lf',
        terminalLogPath,
        '-geometry',
        '100x32+24+24',
        '-e',
        ...options.terminalShellArgv,
      ]),
      env: { ...options.terminalEnv, DISPLAY: display },
      cwd: options.filesFolder,
      isSupervised: true,
      stderr: 'ignore',
    },
  ];
}

function toAccountArgv(account: DesktopAccount, argv: readonly string[]): string[] {
  return [
    'setpriv',
    `--reuid=${String(account.uid)}`,
    `--regid=${String(account.gid)}`,
    '--clear-groups',
    '--',
    ...argv,
  ];
}

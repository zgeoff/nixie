import type { TerminalAccount } from '../shell/terminal-account.ts';
import {
  DISPLAY,
  DISPLAY_HEIGHT,
  DISPLAY_WIDTH,
  NO_HOME,
  SCREEN_ACCOUNT,
  TERMINAL_LOG_PATH,
  VNC_SOCKET_PATH,
  WINDOW_MANAGER_READY_PATH,
} from './constants.ts';
import { toAccountArgv } from './to-account-argv.ts';

export interface DesktopProcess {
  readonly name: string;
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd?: string;

  // the file that the process makes once it is ready, which the processes after it wait for
  readonly readyPath?: string;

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
  const screenEnv = { DISPLAY, HOME: SCREEN_ACCOUNT.home };

  return [
    {
      name: 'display',
      argv: toAccountArgv(SCREEN_ACCOUNT, [
        'Xvfb',
        DISPLAY,
        '-screen',
        '0',
        `${String(DISPLAY_WIDTH)}x${String(DISPLAY_HEIGHT)}x24`,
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
      argv: toAccountArgv(SCREEN_ACCOUNT, [
        'openbox',
        '--startup',
        `touch ${WINDOW_MANAGER_READY_PATH}`,
      ]),
      readyPath: WINDOW_MANAGER_READY_PATH,
      env: screenEnv,
      isSupervised: true,
      stderr: 'ignore',
    },
    {
      name: 'vnc',
      argv: toAccountArgv(SCREEN_ACCOUNT, [
        'x11vnc',
        '-display',
        DISPLAY,

        // -localhost would allow only 127.0.0.1, and x11vnc names a client of its Unix socket localhost
        '-unixsock',
        VNC_SOCKET_PATH,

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
        TERMINAL_LOG_PATH,

        // no program may read the clipboard, move the window or print by an escape sequence
        '-xrm',
        'XTerm*allowWindowOps: false',
        '-xrm',
        'XTerm*printerCommand:',
        '-geometry',
        '100x32+24+24',
        '-e',
        'env',
        '--unset=XENVIRONMENT',
        '--unset=XUSERFILESEARCHPATH',
        `HOME=${options.terminalEnv['HOME'] ?? ''}`,
        ...options.terminalShellArgv,
      ]),

      // The app stands on the display, outside the shell's own namespaces, so nothing that a command
      // can write may set how it works.
      env: {
        ...options.terminalEnv,
        HOME: NO_HOME,
        XENVIRONMENT: '/dev/null',
        XUSERFILESEARCHPATH: '/dev/null',
        DISPLAY,
      },
      cwd: options.filesFolder,
      isSupervised: true,
      stderr: 'ignore',
    },
  ];
}

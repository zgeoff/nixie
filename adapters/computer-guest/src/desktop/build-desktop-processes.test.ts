import { expect, test } from 'bun:test';
import { OWN_ACCOUNT } from '../shell/terminal-account.ts';
import { buildDesktopProcesses } from './build-desktop-processes.ts';
import { TERMINAL_LOG_PATH, VNC_SOCKET_PATH, WINDOW_MANAGER_READY_PATH } from './constants.ts';

function setupTest() {
  const processes = buildDesktopProcesses({
    terminal: { wrap: (argv) => ['as-terminal', ...argv] },
    terminalShellArgv: ['unshare', '--net', 'bash'],
    terminalEnv: { HOME: '/home/computer', HTTP_PROXY: 'http://127.0.0.1:3128' },
    filesFolder: '/home/computer/files',
  });

  const readArgv = (name: string) => {
    const process = processes.find((candidate) => candidate.name === name);

    return process?.argv ?? [];
  };

  return { processes, readArgv };
}

test('it starts the display first, at 1280 by 800 on an abstract socket alone', () => {
  const ctx = setupTest();

  expect(ctx.processes[0]?.name).toBe('display');

  expect(ctx.readArgv('display')).toStrictEqual([
    'setpriv',
    '--reuid=1003',
    '--regid=1003',
    '--clear-groups',
    '--',
    'Xvfb',
    ':99',
    '-screen',
    '0',
    '1280x800x24',
    '-nolisten',
    'tcp',
    '-nolisten',
    'unix',
    '-ac',
    '-noreset',
  ]);
});

test('it has the window manager say when it is ready, before the terminal in the order', () => {
  const ctx = setupTest();

  expect(ctx.processes.map((process) => [process.name, process.readyPath])).toStrictEqual([
    ['display', undefined],
    ['window-manager', WINDOW_MANAGER_READY_PATH],
    ['vnc', undefined],
    ['terminal', undefined],
  ]);

  expect(ctx.readArgv('window-manager').slice(-3)).toStrictEqual([
    'openbox',
    '--startup',
    `touch ${WINDOW_MANAGER_READY_PATH}`,
  ]);
});

test('it listens for VNC on a Unix socket alone, with the primary selection off and no viewer setting the clipboard', () => {
  const ctx = setupTest();
  const vnc = ctx.readArgv('vnc');

  expect(vnc).toIncludeAllMembers(['-noprimary', '-nosetprimary', '-nosetclipboard', '-nopw']);
  expect(vnc[vnc.indexOf('-unixsock') + 1]).toBe(VNC_SOCKET_PATH);
  expect(vnc[vnc.indexOf('-rfbport') + 1]).toBe('0');
  expect(vnc[vnc.indexOf('-rfbportv6') + 1]).toBe('-1');
});

test('it lets a client of the Unix socket through, which x11vnc turns away under -localhost', () => {
  const ctx = setupTest();

  expect(ctx.readArgv('vnc')).not.toContain('-localhost');
});

test('it refuses remote control commands that an X client sends through the display', () => {
  const ctx = setupTest();

  expect(ctx.readArgv('vnc')).toIncludeAllMembers(['-noremote', '-novncconnect']);
});

test('it runs the terminal as its own account, with the namespaced shell, in the files folder', () => {
  const ctx = setupTest();

  expect(ctx.readArgv('terminal')).toStrictEqual([
    'as-terminal',
    'xterm',
    '-l',
    '-lf',
    TERMINAL_LOG_PATH,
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
    'HOME=/home/computer',
    'unshare',
    '--net',
    'bash',
  ]);

  expect(ctx.processes.find((process) => process.name === 'terminal')).toMatchObject({
    cwd: '/home/computer/files',
    env: {
      DISPLAY: ':99',
      HTTP_PROXY: 'http://127.0.0.1:3128',
      HOME: '/nonexistent',
      XENVIRONMENT: '/dev/null',
      XUSERFILESEARCHPATH: '/dev/null',
    },
  });
});

test('it runs the display, the window manager and the VNC server as an account that neither Chromium nor the terminal uses', () => {
  const ctx = setupTest();
  const screen = ['display', 'window-manager', 'vnc'].map((name) => ctx.readArgv(name).slice(0, 3));

  expect(screen).toStrictEqual(
    Array.from({ length: 3 }, () => ['setpriv', '--reuid=1003', '--regid=1003']),
  );
});

test('it leaves a terminal of the test build as the guest’s own user', () => {
  const processes = buildDesktopProcesses({
    terminal: OWN_ACCOUNT,
    terminalShellArgv: ['bash'],
    terminalEnv: {},
    filesFolder: '/files',
  });

  expect(processes.find((process) => process.name === 'terminal')?.argv[0]).toBe('xterm');
});

test('it lets the desktop send its clipboard text to a viewer', () => {
  const ctx = setupTest();

  expect(ctx.readArgv('vnc')).not.toIncludeAnyMembers(['-nosel', '-noclipboard']);
});

test('it shares the guest stderr with the display alone', () => {
  const ctx = setupTest();

  expect(ctx.processes.map((process) => [process.name, process.stderr])).toStrictEqual([
    ['display', 'inherit'],
    ['window-manager', 'ignore'],
    ['vnc', 'ignore'],
    ['terminal', 'ignore'],
  ]);
});

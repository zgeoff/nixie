import { chmod, chown, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { makeAddressCheck, resolveHostAddresses, startSocketProxy } from '@heynixie/egress/address';
import { runComputerGuest } from '@heynixie/wire/computer';
import { ignoreRejection } from '@zgeoff/std';
import { makeBrowserHandler } from './browser/make-browser-handler';
import { buildDesktopProcesses } from './desktop/build-desktop-processes';
import { buildDiskEntries } from './desktop/build-disk-entries';
import {
  chromeAccount,
  chromiumLauncherPath,
  display,
  screenAccount,
  terminalAccount,
  terminalCgroupName,
  terminalLogFolder,
  terminalLogPath,
  terminalMemoryLimitBytes,
  vncConnectWaitMs,
  vncSocketFolder,
  vncSocketPath,
} from './desktop/constants';
import { createTerminalCgroup } from './desktop/create-terminal-cgroup';
import { prepareDisk } from './desktop/prepare-disk';
import { startDesktop } from './desktop/start-desktop';
import { makeComputerHandler } from './make-computer-handler';
import { makeDiskMarker } from './make-disk-marker';
import { makeScanChannel } from './make-scan-channel';
import { makeStdoutWriter } from './make-stdout-writer';
import { makeXDriver } from './screen/make-x-driver';
import { runScreenTool } from './screen/run-screen-tool';
import {
  bridgePort,
  buildProxyEnv,
  buildUnshareArgv,
  makeShellHandler,
} from './shell/make-shell-handler';
import { makeSeparateAccount } from './shell/terminal-account';
import { makeTerminalTextReader } from './takeover/make-terminal-text-reader';
import { connectVNC } from './vnc/connect-vnc';
import { makeVNCRelay } from './vnc/make-vnc-relay';

// The image's guest runs as root, to start the desktop's processes as their own accounts and to put
// the terminal's processes in their cgroup. It hands no root to any of them.
const home = process.env['HOME'] ?? '/home/computer';
const filesFolder = join(home, 'files');
const runFolder = '/run/nixie-computer';
const proxySocketPath = join(runFolder, 'proxy.sock');
const downloadsPath = '/tmp/nixie-downloads';
const screenFolder = '/tmp/nixie-screen';
const bridgeScript = join(dirname(Bun.main), 'bridge.js');

const deniedRanges = (process.env['NIXIE_DENIED_RANGES'] ?? '')
  .split(',')
  .filter((range) => range !== '');

// one stream per open watch, and the web client opens one at a time
const maxVNCStreams = 4;
const channel = makeScanChannel();

const cgroup = await createTerminalCgroup(
  '/sys/fs/cgroup',
  terminalCgroupName,
  terminalMemoryLimitBytes,
);

const account = makeSeparateAccount({
  uid: terminalAccount.uid,
  gid: terminalAccount.gid,
  cgroupProcsPath: cgroup.procsPath,
});

await prepareDisk(buildDiskEntries(home));
await mkdir(downloadsPath, { recursive: true });
await chown(downloadsPath, chromeAccount.uid, chromeAccount.gid);
await chmod(downloadsPath, 0o700);
await mkdir(screenFolder, { recursive: true });
await chown(screenFolder, screenAccount.uid, screenAccount.gid);
await chmod(screenFolder, 0o700);

// The VNC server's socket sits in a folder that only the screen account, which runs the server, and
// root, which runs the guest, can open. Chromium's account and the terminal's can open neither the
// folder nor the socket in it.
await mkdir(vncSocketFolder, { recursive: true });
await chown(vncSocketFolder, screenAccount.uid, screenAccount.gid);
await chmod(vncSocketFolder, 0o700);

// xterm logs the terminal's text where only the terminal account and the guest can open it, and a
// hand-back reads its last lines. A log from an earlier run of the guest is dropped.
await mkdir(terminalLogFolder, { recursive: true });
await chown(terminalLogFolder, terminalAccount.uid, terminalAccount.gid);
await chmod(terminalLogFolder, 0o700);
await rm(terminalLogPath, { force: true });
await mkdir('/tmp/.X11-unix', { recursive: true });
await chmod('/tmp/.X11-unix', 0o1777);

// The terminal's one way out is a proxy on a Unix socket that only the terminal's group reaches. It
// refuses a tunnel, because it cannot read one, and scans through the guest's scan channel.
await mkdir(runFolder, { recursive: true });
await chown(runFolder, 0, terminalAccount.gid);
await chmod(runFolder, 0o710);

await startSocketProxy(
  {
    checkAddress: makeAddressCheck(deniedRanges),
    resolveHost: resolveHostAddresses,
    scanURL: channel.scan,
    scanText: channel.scanText,
    canTunnel: false,
  },
  proxySocketPath,
);

await chown(proxySocketPath, 0, terminalAccount.gid);
await chmod(proxySocketPath, 0o660);

const inheritedEntries = Object.entries(process.env).filter(
  ([name, value]) => value !== undefined && !name.startsWith('NIXIE_'),
);

const baseEnv = Object.fromEntries(inheritedEntries.map(([name, value]) => [name, value ?? '']));
const terminalBaseEnv = { ...baseEnv, HOME: home, USER: terminalAccount.name };
const bridgeURL = `http://127.0.0.1:${String(bridgePort)}`;

await startDesktop({
  locations: { display, vncSocketPath, tmpFolder: '/tmp' },
  processes: buildDesktopProcesses({
    terminal: account,
    terminalShellArgv: buildUnshareArgv(
      { bridgeScript, proxySocketPath },
      ['bash', '-l'],
      'inherit',
    ),
    terminalEnv: { ...buildProxyEnv(terminalBaseEnv, bridgeURL), TERM: 'xterm-256color' },
    filesFolder,
  }),
  onDisplayExit: stopForDisplay,
  log: (line) => {
    process.stderr.write(`${line}\n`);
  },
  restoreFolder: restoreFilesFolder,
});

process.on('SIGTERM', handleStop);
process.on('SIGINT', handleStop);

const browser = makeBrowserHandler({
  home,
  gate: channel.browser,
  resolveHost: resolveHostAddresses,
  timeZone: process.env['NIXIE_TIME_ZONE'] ?? 'UTC',
  ...(process.env['NIXIE_LOCALE'] === undefined ? {} : { locale: process.env['NIXIE_LOCALE'] }),
  deniedRanges,
  isHeadless: false,
  display,
  executablePath: chromiumLauncherPath,
  downloadsPath,
  readTerminalText: makeTerminalTextReader(terminalLogPath),
  screen: {
    makeDriver: () =>
      makeXDriver({ runTool: runScreenTool, shotPath: join(screenFolder, 'shot.png') }),
    settleMs: 300,
  },
});

const shell = makeShellHandler({
  root: filesFolder,
  baseEnv: terminalBaseEnv,
  account,
  proxySocketPath,
  bridgeScript,
  takeIsDiskNew: makeDiskMarker(home),
});

await runComputerGuest(
  {
    input: Bun.stdin.stream(),
    write: makeStdoutWriter(),
  },
  makeComputerHandler({ browser, shell }),
  40 * 1024 * 1024,
  {
    onReady: channel.bind,
    onVNCFrame: makeVNCRelay({
      connect: (events) => connectVNC({ path: vncSocketPath, waitMs: vncConnectWaitMs }, events),
      maxStreams: maxVNCStreams,
    }),
  },
);

await cgroup.kill();

function stopForDisplay(): void {
  process.stderr.write('the display exited\n');
  process.exit(1);
}

// Someone at the terminal can remove or rename the files folder. A plain mkdir fails on a link that
// they left in its place, so root never changes the owner of what a link points at.
async function restoreFilesFolder(folder: string): Promise<void> {
  await mkdir(folder, { mode: 0o700 });
  await chown(folder, terminalAccount.uid, terminalAccount.gid);
}

function handleStop(): void {
  ignoreRejection(stopTerminal(), 'a failed kill is dropped inside, and the exit always follows');
}

async function stopTerminal(): Promise<void> {
  await cgroup.kill();

  process.exit(0);
}

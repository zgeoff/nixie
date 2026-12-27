import { lchown, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { GUEST_PROXY_PORT, GUEST_TUNNEL_PORT } from '@heynixie/sandbox';
import type { Clock } from '@zgeoff/std';
import { ignoreRejection } from '@zgeoff/std';
import { launchBrowser } from '../browser/launch-browser.ts';
import { GUEST_SOCKET_PATH } from '../constants.ts';
import { endEarlierGuests } from '../daemon/end-earlier-guests.ts';
import { makeDiskMarker } from '../daemon/make-disk-marker.ts';
import type { GuestServer } from '../daemon/start-guest-server.ts';
import { startGuestServer } from '../daemon/start-guest-server.ts';
import { buildDesktopProcesses } from '../desktop/build-desktop-processes.ts';
import { buildDiskEntries } from '../desktop/build-disk-entries.ts';
import { collectDesktopPIDs } from '../desktop/collect-desktop-pids.ts';
import {
  CGROUP_ROOT,
  CHROME_ACCOUNT,
  CHROMIUM_LAUNCHER_PATH,
  DISK_FOLDERS,
  DISPLAY,
  DOWNLOADS_FOLDER,
  MEMORY_KILL_PATHS,
  PROXY_SOCKET_PATH,
  SCREEN_ACCOUNT,
  SHOT_FOLDER,
  TERMINAL_ACCOUNT,
  TERMINAL_CGROUP_NAME,
  TERMINAL_LOG_PATH,
  TERMINAL_MEMORY_LIMIT_BYTES,
  VNC_CONNECT_WAIT_MS,
  VNC_SOCKET_PATH,
  WINDOW_MANAGER_READY_PATH,
} from '../desktop/constants.ts';
import { createTerminalCgroup } from '../desktop/create-terminal-cgroup.ts';
import { enableMemoryControl } from '../desktop/enable-memory-control.ts';
import { prepareDisk } from '../desktop/prepare-disk.ts';
import { prepareFolders } from '../desktop/prepare-folders.ts';
import { readMemoryKills } from '../desktop/read-memory-kills.ts';
import { removeProcesses } from '../desktop/remove-processes.ts';
import { removeStaleFiles } from '../desktop/remove-stale-files.ts';
import { startDesktop } from '../desktop/start-desktop.ts';
import { toAccountArgv } from '../desktop/to-account-argv.ts';
import type { Desktop } from '../desktop/types.ts';
import { makeLeavingScan } from '../gate/make-leaving-scan.ts';
import { makeXDriver } from '../screen/make-x-driver.ts';
import { runScreenTool } from '../screen/run-screen-tool.ts';
import { buildProxyEnv } from '../shell/build-proxy-env.ts';
import { BRIDGE_PORT, buildUnshareArgv } from '../shell/build-unshare-argv.ts';
import { makeShellAnswerer } from '../shell/make-shell-answerer.ts';
import { startProxySocket } from '../shell/start-proxy-socket.ts';
import { makeSeparateAccount } from '../shell/terminal-account.ts';
import { makeTerminalTextReader } from '../takeover/make-terminal-text-reader.ts';
import { connectVNC } from '../vnc/connect-vnc.ts';
import { makeDesk } from './make-desk.ts';

export interface GuestStart {
  // the program that runs a command inside its own network namespace
  readonly bridgeScript: string;
  readonly idleMs: number;
  readonly clock: Clock;
  readonly log: (line: string) => void;
  readonly exit: (exitCode: number) => void;
}

// Starts the desktop of the image and serves it. It runs as root, to start each process as its own
// account and to put the terminal's in their cgroup, and hands no root to any of them.
export async function startGuest(start: GuestStart): Promise<void> {
  const running: { server: GuestServer | null; desktop: Desktop | null } = {
    server: null,
    desktop: null,
  };

  const ending = { exitCode: 0, hasBegun: false };

  const end = (exitCode: number): void => {
    ending.exitCode = Math.max(ending.exitCode, exitCode);

    if (ending.hasBegun) {
      return;
    }

    ending.hasBegun = true;

    // a signal that comes while the desktop starts waits for the server, which ends in order
    if (running.server !== null) {
      ignoreRejection(stopServer(running.server), 'the exit follows whatever failed');
    }
  };

  const stopServer = async (server: GuestServer): Promise<void> => {
    try {
      await server.stop();
    } catch {
      start.exit(1);
    }
  };

  // before the display starts, so that no signal leaves it behind
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.on(signal, () => {
      end(0);
    });
  }

  // Before the terminal's cgroup, because an earlier guest that still runs starts its terminal again.
  await endEarlierGuests(start.clock);
  await removeDesktop(start.clock);
  await enableMemoryControl(CGROUP_ROOT);

  const cgroup = await createTerminalCgroup(
    CGROUP_ROOT,
    TERMINAL_CGROUP_NAME,
    TERMINAL_MEMORY_LIMIT_BYTES,
  );

  // before the profile's folder is made, which would make the disk read as used
  const takeIsNewDisk = await makeDiskMarker(DISK_FOLDERS);

  await prepareDisk(buildDiskEntries(DISK_FOLDERS));
  await prepareFolders();

  // what an earlier guest's terminal showed, and the sign that its window manager was ready
  await removeStaleFiles([TERMINAL_LOG_PATH, WINDOW_MANAGER_READY_PATH]);

  const account = makeSeparateAccount({
    uid: TERMINAL_ACCOUNT.uid,
    gid: TERMINAL_ACCOUNT.gid,
    cgroupProcsPath: cgroup.procsPath,
  });

  await startProxySocket({
    path: PROXY_SOCKET_PATH,
    port: GUEST_PROXY_PORT,
    gid: TERMINAL_ACCOUNT.gid,
  });

  const terminalProxyURL = `http://127.0.0.1:${String(BRIDGE_PORT)}`;
  const bridge = { script: start.bridgeScript, socketPath: PROXY_SOCKET_PATH };

  // nothing else of the guest's own environment reaches a command
  const terminalEnv = {
    HOME: DISK_FOLDERS.home,
    USER: TERMINAL_ACCOUNT.name,
    PATH: process.env['PATH'] ?? '/usr/local/bin:/usr/bin:/bin',
    LANG: process.env['LANG'] ?? 'C.UTF-8',
  };

  running.desktop = await startDesktop({
    locations: { display: DISPLAY, vncSocketPath: VNC_SOCKET_PATH, tmpFolder: '/tmp' },
    processes: buildDesktopProcesses({
      terminal: account,
      terminalShellArgv: buildUnshareArgv(bridge, ['bash', '-l'], 'inherit'),
      terminalEnv: {
        ...buildProxyEnv(terminalEnv, terminalProxyURL),
        TERM: 'xterm-256color',
      },
      filesFolder: DISK_FOLDERS.files,
    }),
    onDisplayExit: () => {
      start.log('the display exited');

      end(1);
    },
    log: start.log,
    restoreFolder: restoreFilesFolder,
  });

  const shell = makeShellAnswerer({
    root: DISK_FOLDERS.files,
    baseEnv: terminalEnv,
    account,
    bridge,
    clock: start.clock,
  });

  const stopDesktop = async (): Promise<void> => {
    running.desktop?.stop();

    await cgroup.kill();

    await removeDesktop(start.clock);
  };

  await removeStaleFiles([GUEST_SOCKET_PATH]);
  await mkdir(dirname(GUEST_SOCKET_PATH), { recursive: true, mode: 0o700 });

  running.server = await startGuestServer({
    socketPath: GUEST_SOCKET_PATH,
    guestID: crypto.randomUUID(),
    idleMs: start.idleMs,
    clock: start.clock,
    log: start.log,
    takeIsNewDisk,
    readMemoryKills: () => readMemoryKills(MEMORY_KILL_PATHS),
    openDesk: (deskStart) =>
      makeDesk({
        start: deskStart,
        launch: (hasTypedValue) =>
          launchBrowser({
            profile: DISK_FOLDERS.profile,
            proxyPort: GUEST_TUNNEL_PORT,
            account: { wrap: (argv) => toAccountArgv(CHROME_ACCOUNT, argv) },
            timeZone: deskStart.hello.timeZone,
            locale: deskStart.hello.locale,
            display: DISPLAY,
            downloadsPath: DOWNLOADS_FOLDER,
            executablePath: CHROMIUM_LAUNCHER_PATH,
            scan: makeLeavingScan(GUEST_TUNNEL_PORT, start.clock),
            hasTypedValue,
            checkRequest: deskStart.checkRequest,
            log: start.log,
          }),
        driver: makeXDriver({
          runTool: runScreenTool,
          shotPath: join(SHOT_FOLDER, 'shot.jpg'),
        }),
        shell,
        connectScreen: (events) =>
          connectVNC({ path: VNC_SOCKET_PATH, waitMs: VNC_CONNECT_WAIT_MS }, events),
        readTerminalText: makeTerminalTextReader(TERMINAL_LOG_PATH, TERMINAL_ACCOUNT.uid),
        clock: start.clock,
      }),
    stopDesktop,
    onEnded: () => {
      start.exit(ending.exitCode);
    },
  });

  if (ending.hasBegun) {
    await stopServer(running.server);
  }
}

const DESKTOP_UIDS = [CHROME_ACCOUNT.uid, SCREEN_ACCOUNT.uid, TERMINAL_ACCOUNT.uid];

async function removeDesktop(clock: Clock): Promise<void> {
  await removeProcesses((processes) => collectDesktopPIDs(processes, DESKTOP_UIDS), clock);
}

// Someone at the terminal can remove or rename the files folder. A plain mkdir fails on a link that
// they left in its place, so root never changes the owner of what a link points at.
async function restoreFilesFolder(folder: string): Promise<void> {
  await mkdir(folder, { mode: 0o700 });
  await lchown(folder, TERMINAL_ACCOUNT.uid, TERMINAL_ACCOUNT.gid);
}

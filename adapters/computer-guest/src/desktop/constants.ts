import { FILES_FOLDER, PROFILE_FOLDER } from '@heynixie/computer-wire';
import type { DiskFolders } from './types.ts';

// The accounts, paths and numbers of the computer image. The Dockerfile creates the accounts with
// these ids, and a test checks that the two agree.

export interface DesktopAccount {
  readonly name: string;
  readonly uid: number;
  readonly gid: number;
  readonly home: string;
}

// Chromium runs as one account, and the terminal and every command as another. The window manager,
// the display and the VNC server run as a third, so neither of the first two shares a user with the
// screen. No account may trace or signal another's processes, which different ids give.
export const CHROME_ACCOUNT: DesktopAccount = {
  name: 'chrome',
  uid: 1001,
  gid: 1001,
  home: '/home/chrome',
};

export const TERMINAL_ACCOUNT: DesktopAccount = {
  name: 'terminal',
  uid: 1002,
  gid: 1002,
  home: '/home/computer',
};

// the folders of the disk, the last two of which nixie copies to a new version of the desktop
export const DISK_FOLDERS: DiskFolders = {
  home: TERMINAL_ACCOUNT.home,
  profile: PROFILE_FOLDER,
  files: FILES_FOLDER,
};

export const SCREEN_ACCOUNT: DesktopAccount = {
  name: 'screen',
  uid: 1003,
  gid: 1003,
  home: '/home/screen',
};

export const DISPLAY = ':99';
export const DISPLAY_WIDTH = 1280;
export const DISPLAY_HEIGHT = 800;

// The VNC server listens on a Unix socket alone, in a folder that only the screen account, which
// runs the server, and the guest, which runs as root, can open. It listens on no TCP port, so a page
// in Chromium, which runs as another account, has no way to reach it.
export const VNC_SOCKET_FOLDER = '/run/nixie-vnc';
export const VNC_SOCKET_PATH = `${VNC_SOCKET_FOLDER}/vnc.sock`;

// How long the guest tries a missing socket again. On a cold start the server listened within a
// second of the first try, and a supervised restart waits a second more.
export const VNC_CONNECT_WAIT_MS = 5000;

// The home of the terminal app, which is not there, so the app reads no settings of its account's.
export const NO_HOME = '/nonexistent';

// Where xterm logs what the terminal shows, in a folder that only the terminal's account and root
// open. A hand-back reads its last lines.
export const TERMINAL_LOG_FOLDER = '/var/lib/nixie-terminal';
export const TERMINAL_LOG_PATH = `${TERMINAL_LOG_FOLDER}/terminal.log`;

// the memory that the terminal's processes and every command share, so a heavy command ends itself
// before it takes Chromium's memory
export const TERMINAL_MEMORY_LIMIT_BYTES = 512 * 1024 * 1024;
export const CGROUP_ROOT = '/sys/fs/cgroup';
export const TERMINAL_CGROUP_NAME = 'nixie-terminal';

// Where the kernel counts the processes it stopped for memory. The top group of a container counts
// its own. That of a VM has no such file, and there the count of the whole machine is the desktop's.
export const MEMORY_KILL_PATHS = [`${CGROUP_ROOT}/memory.events`, '/proc/vmstat'];

// the program that Playwright starts in place of Chromium: it drops to the Chromium account first
export const CHROMIUM_LAUNCHER_PATH = '/usr/local/bin/nixie-chromium';

// where Chromium's downloads land before the guest reads them
export const DOWNLOADS_FOLDER = '/tmp/nixie-downloads';

// where the picture of the screen lands before the guest reads it
export const SHOT_FOLDER = '/tmp/nixie-screen';

// the file that the window manager makes once it takes windows
export const WINDOW_MANAGER_READY_PATH = `${SHOT_FOLDER}/window-manager-ready`;

// the unix socket of the proxy, which the terminal's group alone can open
export const PROXY_SOCKET_FOLDER = '/run/nixie-computer';
export const PROXY_SOCKET_PATH = `${PROXY_SOCKET_FOLDER}/proxy.sock`;

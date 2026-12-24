import { chmod, chown, mkdir, rm } from 'node:fs/promises';
import {
  CHROME_ACCOUNT,
  DOWNLOADS_FOLDER,
  PROXY_SOCKET_FOLDER,
  SCREEN_ACCOUNT,
  SHOT_FOLDER,
  TERMINAL_ACCOUNT,
  TERMINAL_LOG_FOLDER,
  TERMINAL_LOG_PATH,
  VNC_SOCKET_FOLDER,
} from './constants.ts';

interface AccountFolder {
  readonly path: string;
  readonly uid: number;
  readonly gid: number;
  readonly mode: number;
}

// Each folder opens to the one account that needs it, and to root.
const FOLDERS: readonly AccountFolder[] = [
  { path: DOWNLOADS_FOLDER, uid: CHROME_ACCOUNT.uid, gid: CHROME_ACCOUNT.gid, mode: 0o700 },
  { path: SHOT_FOLDER, uid: SCREEN_ACCOUNT.uid, gid: SCREEN_ACCOUNT.gid, mode: 0o700 },
  { path: VNC_SOCKET_FOLDER, uid: SCREEN_ACCOUNT.uid, gid: SCREEN_ACCOUNT.gid, mode: 0o700 },
  {
    path: TERMINAL_LOG_FOLDER,
    uid: TERMINAL_ACCOUNT.uid,
    gid: TERMINAL_ACCOUNT.gid,
    mode: 0o700,
  },
  { path: PROXY_SOCKET_FOLDER, uid: 0, gid: TERMINAL_ACCOUNT.gid, mode: 0o710 },
  { path: '/tmp/.X11-unix', uid: 0, gid: 0, mode: 0o1777 },
];

// Makes the folders that the desktop's processes share with the guest, and drops the terminal's log
// of an earlier run. An account could leave a link in place of its folder under /tmp, so each folder
// there is made anew.
export async function prepareFolders(): Promise<void> {
  await rm(TERMINAL_LOG_PATH, { force: true });

  for (const folder of FOLDERS) {
    if (folder.path.startsWith('/tmp/')) {
      await rm(folder.path, { recursive: true, force: true });
    }

    await mkdir(folder.path, { recursive: true });
    await chown(folder.path, folder.uid, folder.gid);
    await chmod(folder.path, folder.mode);
  }
}

// The command that opens one connection to the guest, in a sandbox of the computer image.
export const COMPUTER_GUEST_ARGV = ['bun', '/opt/nixie/guest.js', 'connect'] as const;

// The folder of the guest's socket, which root alone opens.
export const GUEST_FOLDER = '/run/nixie-guest';
export const GUEST_SOCKET_PATH = `${GUEST_FOLDER}/guest.sock`;
export const GUEST_LOCK_PATH = `${GUEST_FOLDER}/start.lock`;
export const GUEST_LOG_PATH = `${GUEST_FOLDER}/guest.log`;

// how long the guest runs on once nobody is connected
export const GUEST_IDLE_MS = 3 * 60_000;

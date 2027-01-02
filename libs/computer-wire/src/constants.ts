// Around a control's name in a page's text. The guest takes both out of what the page itself says.
export const CONTROL_OPEN = String.fromCodePoint(0xe0_00);
export const CONTROL_CLOSE = String.fromCodePoint(0xe0_01);
export const SCREEN_WIDTH = 1280;
export const SCREEN_HEIGHT = 800;

// The most a frame of either side holds.
export const MAX_FRAME_BYTES = 40 * 1024 * 1024;

// What a new version of the desktop keeps of the old one: the browser's profile and the files.
export const PROFILE_FOLDER = '/home/computer/profile';
export const FILES_FOLDER = '/home/computer/files';

// The command that connects to the desktop's guest, and starts one first when none runs.
export const CONNECT_ARGV = ['bun', '/opt/nixie/guest.js', 'connect'] as const;
export const PREVIEW_ARGV = ['bun', '/opt/nixie/guest.js', 'preview'] as const;

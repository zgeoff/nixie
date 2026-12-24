import type { SandboxLimits } from '@heynixie/sandbox';

// How many replays the program runs side by side.
export const REPLAY_SLOTS = 4;

// Four engines of 64 MB, each in a process of its own.
export const SCRIPT_LIMITS: SandboxLimits = { vcpus: 2, memoryMiB: 1024, diskMiB: 4096 };
export const SCRIPT_GUEST_FILE = 'script-guest.js';
export const SCRIPT_GUEST_PATH = `/tmp/${SCRIPT_GUEST_FILE}`;

// The engine stops a script at its own limit, and this is for one that the engine couldn't stop.
export const CHILD_LIMIT_MS = 2000;

// A replay with no answer by now counts as broken.
export const ANSWER_LIMIT_MS = 3000;

// How long the program's request for work stays open while there is none.
export const WORK_WAIT_MS = 20_000;

// The variables that tell the script's file which part it plays.
export const OPENING_VARIABLE = 'SCRIPT_GUEST_OPENING';
export const CHILD_VARIABLE = 'SCRIPT_GUEST_CHILD';

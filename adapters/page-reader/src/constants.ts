import type { SandboxLimits } from '@heynixie/sandbox';

// One page of a few megabytes at a time, on an engine that needs little beside it.
export const PAGE_LIMITS: SandboxLimits = { vcpus: 1, memoryMiB: 512, diskMiB: 4096 };
export const PAGE_GUEST_FILE = 'page-guest.js';
export const PAGE_GUEST_PATH = `/tmp/${PAGE_GUEST_FILE}`;

// A longer link is left out of the page. Sites refuse an address of this size.
export const MAX_LINK_CHARS = 8192;

// How many bytes the targets of a page's links may take for each byte that its text may have. A target
// is longer than the text that marks it, so a page full of links still fills its text limit.
export const LINK_BYTES_PER_TEXT_BYTE = 4;

// the bytes of the shortest link mark in the text
export const MIN_LINK_MARK_BYTES = 7;

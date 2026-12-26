// The largest body the proxy holds while it scans it.
export const MAX_SCANNED_BYTES = 1024 * 1024;

// What the bodies one proxy holds may take together, so its guest can't use up the host's memory.
export const MAX_HELD_BYTES = 32 * 1024 * 1024;

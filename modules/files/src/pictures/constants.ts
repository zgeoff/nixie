// Bun.Image refuses a canvas past this many pixels from its header, before it decodes, so a small
// file that claims a huge canvas can't take the host's memory: 25 million pixels decode to 100 MB.
export const MAX_PIXELS = 25_000_000;
export const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

// Red, green, blue and alpha, which is what Bun encodes every PNG as.
export const BYTES_PER_PIXEL = 4;

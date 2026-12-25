export const RAW_ENCODING = 0;
export const COPY_RECT_ENCODING = 1;
export const ZRLE_ENCODING = 16;
export const DESKTOP_SIZE_ENCODING = -223;
export const CURSOR_ENCODING = -239;

// The encodings a viewer may ask for, which are the ones whose size the filter can read without
// decoding: Raw, CopyRect, ZRLE, which leads with its length, and the two pseudo-encodings that a
// viewer needs to draw the desktop. The client filter cuts every other one from a viewer's list.
export const FRAMED_ENCODINGS: readonly number[] = [
  RAW_ENCODING,
  COPY_RECT_ENCODING,
  ZRLE_ENCODING,
  DESKTOP_SIZE_ENCODING,
  CURSOR_ENCODING,
];

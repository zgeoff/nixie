import { MOST_REQUEST_BYTES } from '../constants.ts';

export interface RequestSize {
  readonly fileBytes: number;

  // The rest of the request, with no file in it.
  readonly otherBytes: number;
}

// Whether the file fits in the request itself, where base64 makes 4 bytes of each 3.
export function isInline(size: RequestSize): boolean {
  return size.otherBytes + Math.ceil(size.fileBytes / 3) * 4 <= MOST_REQUEST_BYTES;
}

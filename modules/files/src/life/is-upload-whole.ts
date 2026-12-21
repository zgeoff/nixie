import type { HeldFile } from './create-held-files.ts';
import { isPictureType } from './is-picture-type.ts';

// Whether an upload's bytes are what its operation said: as long as it said, and a picture only when
// they start as one. Every check of an upload's bytes goes here, before they are stored.
export function isUploadWhole(held: HeldFile, bytes: Uint8Array): boolean {
  return bytes.byteLength === held.bytes && isPictureType(held.mediaType, bytes);
}

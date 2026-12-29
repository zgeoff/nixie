import type { UploadRule } from '../types.ts';

export function pickUploadRule(
  uploads: readonly UploadRule[],
  mediaType: string,
): UploadRule | undefined {
  return uploads.find((rule) => rule.types === '*' || rule.types.includes(mediaType));
}

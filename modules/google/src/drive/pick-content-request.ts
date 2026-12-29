import { DOC_TYPE, SHEET_TYPE, SLIDES_TYPE } from './constants.ts';
import { pickFileType } from './pick-file-type.ts';

export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

// export: Google turns its own type into mimeType. A Sheet gives its first sheet alone.
export type ContentRequest =
  | { readonly kind: 'export'; readonly mimeType: string }
  | { readonly kind: 'text' }
  | { readonly kind: 'picture' }
  | { readonly kind: 'file' }
  | { readonly kind: 'unsupported' };

const EXPORTS: ReadonlyMap<string, string> = new Map([
  [DOC_TYPE, 'text/markdown'],
  [SHEET_TYPE, 'text/csv'],
  [SLIDES_TYPE, 'text/plain'],
]);

// How nixie gets at what a file holds.
export function pickContentRequest(mimeType: string): ContentRequest {
  const exported = EXPORTS.get(mimeType);

  if (exported !== undefined) {
    return { kind: 'export', mimeType: exported };
  }

  if (PICTURE_TYPES.some((picture) => picture === mimeType)) {
    return { kind: 'picture' };
  }

  if (mimeType.startsWith('application/vnd.google-apps.')) {
    return { kind: 'unsupported' };
  }

  return { kind: pickFileType(mimeType) === 'text' ? 'text' : 'file' };
}

import type { PageField } from '../types.ts';

// A field of a page on https://tide.example, whose form sends to the same site.
export function buildPageField(
  field: Partial<PageField> & Pick<PageField, 'control' | 'role'>,
): PageField {
  return {
    origin: 'https://tide.example',
    depth: 0,
    postsTo: 'https://tide.example',
    form: 0,
    skipped: null,
    ...field,
  };
}

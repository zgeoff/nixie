import { collectPageNeeds } from './collect-page-needs.ts';
import { DEFAULT_ENTRY, PICTURES } from './constants.ts';
import type { PageNeeds, WidgetBody } from './constants.ts';
import { isPageCode } from './is-page-code.ts';

type PageBody = Pick<WidgetBody, 'manifest' | 'images'> & {
  readonly files: readonly Pick<WidgetBody['files'][number], 'path'>[];
};

// What the page of a revision needs, from the contents of its page, its scripts and its styles, by
// their paths. A file whose contents are left out names nothing.
export function buildPageNeeds(
  body: PageBody,
  contents: ReadonlyMap<string, Uint8Array>,
): PageNeeds {
  const entry = body.manifest.entry ?? DEFAULT_ENTRY;

  const decodeText = (path: string): string | null => {
    const bytes = contents.get(path);

    return bytes === undefined ? null : new TextDecoder().decode(bytes);
  };

  const files = body.files.map((file) => ({
    path: file.path,
    text: isPageCode(file.path) ? decodeText(file.path) : null,
  }));

  // a page may name a declared picture by its address too
  const pictures = body.images.map((image) => ({
    path: `${PICTURES}${image.originalID}`,
    text: null,
  }));

  const needs = collectPageNeeds({
    entry,
    html: decodeText(entry),
    files: [...files, ...pictures],
  });

  return body.files.some((file) => file.path === entry)
    ? needs
    : { ...needs, problems: [`The widget has no page at ${entry}.`, ...needs.problems] };
}

import type { ProjectFileParts, ProjectReader } from '../project/read-project-file.ts';
import type { WidgetBody } from './constants.ts';
import type { PageFile } from './list-page-problems.ts';

export interface PageText {
  readonly entry: string;

  // null when the widget has no page there
  readonly html: string | null;
  readonly files: readonly PageFile[];

  // the paths of the files that no longer open, such as a copy of a file that was forgotten
  readonly gone: readonly string[];
}

const CODE = /\.(?:m?js|cjs|css)$/iu;

export const DEFAULT_ENTRY = 'index.html';

// Opens every file of a revision, and gives the texts of those that name other files: its page, its
// scripts and its styles.
export async function readPageSource(
  context: ProjectReader,
  parts: Pick<ProjectFileParts, 'files'>,
  body: WidgetBody,
): Promise<PageText> {
  const entry = body.manifest.entry ?? DEFAULT_ENTRY;
  const page: { html: string | null } = { html: null };
  const files: PageFile[] = [];
  const gone: string[] = [];

  for (const file of body.files) {
    const read = await parts.files.readOwn(context, file.fileID);

    if (read.kind !== 'read') {
      gone.push(file.path);
    }

    const text =
      read.kind === 'read' && (CODE.test(file.path) || file.path === entry)
        ? new TextDecoder().decode(read.bytes)
        : null;

    if (file.path === entry) {
      page.html = text;
    }

    files.push({ path: file.path, text: CODE.test(file.path) ? text : null });
  }

  return { entry, html: page.html, files, gone };
}

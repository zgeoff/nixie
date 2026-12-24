import type { ProjectFileParts, ProjectReader } from '../project/read-project-file.ts';
import type { WidgetBody } from './constants.ts';
import type { PageFile } from './list-page-problems.ts';

export interface PageText {
  readonly entry: string;

  // null when the widget has no page there
  readonly html: string | null;
  readonly files: readonly PageFile[];
}

const CODE = /\.(?:m?js|cjs|css)$/iu;

export const DEFAULT_ENTRY = 'index.html';

// The texts of a revision that name other files: its page, its scripts and its styles.
export async function readPageSource(
  context: ProjectReader,
  parts: Pick<ProjectFileParts, 'files'>,
  body: WidgetBody,
): Promise<PageText> {
  const entry = body.manifest.entry ?? DEFAULT_ENTRY;

  const readText = async (fileID: string): Promise<string | null> => {
    const read = await parts.files.readOwn(context, fileID);

    return read.kind === 'read' ? new TextDecoder().decode(read.bytes) : null;
  };

  const page = body.files.find((file) => file.path === entry);
  const files: PageFile[] = [];

  for (const file of body.files) {
    const text = CODE.test(file.path) ? await readText(file.fileID) : null;

    files.push({ path: file.path, text });
  }

  return { entry, html: page === undefined ? null : await readText(page.fileID), files };
}

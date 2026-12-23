import type { MessageFile } from './types.ts';

// One line for each file a message holds, which come after its words.
export function renderFileLines(files: readonly MessageFile[]): readonly string[] {
  return files.map((file) =>
    'isDamaged' in file
      ? `<file id="${file.file}" damaged="true"/>`
      : `<file id="${file.file}" name="${escapeAttribute(file.name)}" type="${escapeAttribute(file.mediaType)}" bytes="${String(file.bytes)}"/>`,
  );
}

// Every character that ends a line, in any reader the model's text passes through.
const LINE_BREAKS = /[\n\v\f\r\u{85}\u{2028}\u{2029}]/gu;

function escapeAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll(LINE_BREAKS, (found) => `&#${String(found.codePointAt(0))};`);
}

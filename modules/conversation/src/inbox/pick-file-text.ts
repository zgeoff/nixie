import type { ThreadFile } from '../types.ts';

// The message's text as the model reads it: one line after the text for each file it holds. A file
// that has gone, which reads as null, gets no line.
export function pickFileText(text: string, files: readonly (ThreadFile | null)[]): string {
  const lines = files.flatMap((file) =>
    file === null
      ? []
      : [
          `<file id="${file.shortID}" name="${escapeAttribute(file.name)}" type="${escapeAttribute(file.mediaType)}" bytes="${file.bytes}"/>`,
        ],
  );

  return [text, ...lines].join('\n');
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('\n', '&#10;')
    .replaceAll('\r', '&#13;');
}

import { extname } from 'node:path';
import { readCodeFile } from '@heynixie/connectors/code';
import { manifestPath } from '../read/read-draft';
import type { WidgetContext } from '../types';
import { WidgetError } from '../widget-error';

const mediaTypes: Readonly<Record<string, string>> = {
  '.html': 'text/html',
  '.htm': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

interface FileInput {
  readonly body?: string;
  readonly file?: string;
  readonly mediaType?: string;
}

export async function readFileChange(ctx: WidgetContext, path: string, input: FileInput) {
  if (path === manifestPath) {
    throw new WidgetError(
      'RESERVED_PATH',
      'Set metadata through the widget fields instead of writing widget.json.',
    );
  }

  if ((input.body === undefined) === (input.file === undefined)) {
    throw new WidgetError('INVALID_FILE', 'Give each file either body or file.');
  }

  const fallback = input.body === undefined ? 'application/octet-stream' : 'text/plain';
  const mediaType = input.mediaType ?? mediaTypes[extname(path).toLowerCase()] ?? fallback;

  if (input.file !== undefined) {
    const read = await readCodeFile(ctx.options.log, { thread: ctx.thread, fileID: input.file });

    if (read.kind !== 'ok') {
      throw new WidgetError('MISSING_FILE', `No readable file ${input.file} on this thread.`);
    }

    return { put: path, mediaType, bytes: read.bytes };
  }

  return { put: path, mediaType, bytes: new TextEncoder().encode(input.body) };
}

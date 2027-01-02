import { z } from 'zod';
import { failures } from '../failures.ts';
import { toGeminiMediaType } from '../question/to-gemini-media-type.ts';
import { parseJSONText } from '../reply/parse-json-text.ts';
import { sendRequest } from '../reply/send-request.ts';
import type { Asked, GeminiLine, UploadedFile } from '../types.ts';
import { UPLOADED_FILE } from './uploaded-file.ts';

const uploadReply = z.object({ file: UPLOADED_FILE });

// Uploads the file in one piece. Gemini may still have to read it through before it can listen.
export async function uploadRecording(line: GeminiLine, asked: Asked): Promise<UploadedFile> {
  const api = new URL(line.url);

  const started = await sendRequest(line, {
    method: 'POST',
    url: `${api.origin}/upload${api.pathname}/files`,
    headers: {
      'content-type': 'application/json',
      'x-goog-upload-protocol': 'resumable',
      'x-goog-upload-command': 'start',
      'x-goog-upload-header-content-length': String(asked.bytes.byteLength),
      'x-goog-upload-header-content-type': toGeminiMediaType(asked.mediaType),
    },
    body: JSON.stringify({ file: { display_name: 'recording' } }),
    isBilled: false,
  });

  const address = URL.parse(started.headers.get('x-goog-upload-url') ?? '');

  // The key and the recording go to this address, so only the listener's own origin gets them.
  if (address?.origin !== api.origin) {
    throw failures.notTaken();
  }

  const sent = await sendRequest(line, {
    method: 'POST',
    url: address.href,
    headers: { 'x-goog-upload-offset': '0', 'x-goog-upload-command': 'upload, finalize' },
    body: asked.bytes,
    mayLeaveFile: true,
    isBilled: false,
  });

  const parsed = uploadReply.safeParse(parseJSONText(sent.text));

  if (!parsed.success) {
    line.noteRemovalFailed();
    throw failures.notTaken();
  }

  return parsed.data.file;
}

import { LOOK_EVERY_MS } from '../constants.ts';
import { failures } from '../failures.ts';
import { parseJSONText } from '../reply/parse-json-text.ts';
import { sendRequest } from '../reply/send-request.ts';
import type { GeminiLine, UploadedFile } from '../types.ts';
import { UPLOADED_FILE } from './uploaded-file.ts';

// Looks each second until Gemini has read the file through, and gives the address it then goes by.
export async function waitUntilReady(line: GeminiLine, uploaded: UploadedFile): Promise<string> {
  let found = uploaded;

  while (found.state === 'PROCESSING') {
    await line.clock.sleep(LOOK_EVERY_MS, line.signal);

    line.signal.throwIfAborted();

    const looked = await sendRequest(line, {
      method: 'GET',
      url: `${line.url}/${uploaded.name}`,
      isBilled: false,
    });

    const parsed = UPLOADED_FILE.safeParse(parseJSONText(looked.text));

    if (!parsed.success) {
      throw failures.notProcessed();
    }

    found = parsed.data;
  }

  if (found.state !== undefined && found.state !== 'ACTIVE') {
    throw failures.notProcessed();
  }

  return found.uri;
}

import type { Clock } from '@heynixie/kernel';
import { createGeminiListener } from '@heynixie/listener-gemini';
import { createRecordings } from '@heynixie/recordings';
import type { RecordingsOptions } from '@heynixie/recordings';

// Questions about a recording, which Gemini listens to once you paste a key for it.
export function buildNixieRecordings(
  clock: Clock,
  options: Pick<RecordingsOptions, 'paid' | 'readZone'>,
) {
  return createRecordings({ listener: createGeminiListener({ clock }), ...options });
}

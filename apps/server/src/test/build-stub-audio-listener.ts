import type { AudioListener } from '@heynixie/connectors/listen';

// The listener of a test build, in place of the real one, so a journey listens without a key, a
// network or a charge. Each answer repeats the question, the part of the file asked about and the
// type and length of the file, so a journey tells the calls apart.
export function buildStubAudioListener(): AudioListener {
  return {
    listen: (request) => {
      const range =
        request.fromSeconds === undefined && request.toSeconds === undefined
          ? 'the whole file'
          : `${String(request.fromSeconds ?? 0)}s to ${String(request.toSeconds ?? request.durationSeconds)}s`;

      return Promise.resolve({
        kind: 'answered',
        text: `Heard ${range} of a ${String(request.durationSeconds)} second ${request.mediaType} file. You asked: ${request.question}`,
        costUSD: 0,
      });
    },
  };
}

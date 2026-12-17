import type { HttpSend } from '../types.ts';

interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly redirect: 'follow' | 'manual' | 'error';
  readonly body: string;
}

export interface RecordedSend {
  readonly send: HttpSend;
  readonly requests: readonly RecordedRequest[];
}

// Records each request the bound fetch hands on, and answers each with the next response the test
// gave, or a 500 when none is left.
export function buildRecordedSend(answers: readonly Response[]): RecordedSend {
  const requests: RecordedRequest[] = [];
  const left = [...answers];

  return {
    requests,
    send: async (url, init) => {
      const request = new Request(url, init);

      requests.push({
        url: request.url,
        method: request.method,
        headers: Object.fromEntries(request.headers),
        redirect: init.redirect ?? 'follow',
        body: await request.text(),
      });

      return left.shift() ?? new Response('no answer left', { status: 500 });
    },
  };
}

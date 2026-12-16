export interface RecordedRequest {
  readonly method: string;
  readonly url: string;
}

export interface RecordingFetch {
  readonly fetch: typeof fetch;

  // each request the fetch got, in order
  readonly requests: RecordedRequest[];
}

// A fetch that answers each request itself and keeps what it was asked, so a test sees which
// requests left through the fetch it passed in.
export function buildRecordingFetch(answer: (request: Request) => Response): RecordingFetch {
  const requests: RecordedRequest[] = [];

  const recording = (
    input: string | URL | Request,
    init?: BunFetchRequestInit,
  ): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);

    const request = new Request(url, init);

    requests.push({ method: request.method, url: request.url });

    return Promise.resolve(answer(request));
  };

  return { fetch: Object.assign(recording, { preconnect: fetch.preconnect }), requests };
}

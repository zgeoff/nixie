import { buildScriptedFetch } from './build-scripted-fetch.ts';
import type { ScriptedAnswer, ScriptedFetch } from './build-scripted-fetch.ts';

export interface ScriptedModelAPI extends ScriptedFetch {
  readonly baseURL: string;
  readonly stop: () => Promise<void>;
}

// The scripted model API on a local port, for a guest that sends with its own fetch.
export function serveScriptedModelAPI(answers: readonly ScriptedAnswer[]): ScriptedModelAPI {
  const scripted = buildScriptedFetch(answers);

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) =>
      scripted.send(request.url, {
        method: request.method,
        headers: request.headers,
        body: await request.text(),
        signal: request.signal,
      }),
  });

  return {
    ...scripted,
    baseURL: `http://127.0.0.1:${server.port}`,
    stop: () => server.stop(true),
  };
}

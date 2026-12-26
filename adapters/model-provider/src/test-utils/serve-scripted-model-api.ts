import { buildScriptedFetch } from './build-scripted-fetch.ts';
import type { ScriptedAnswer, ScriptedFetch } from './build-scripted-fetch.ts';

export interface ScriptedModelAPI extends ScriptedFetch {
  readonly baseURL: string;

  // The signal of each request, in order, which aborts once the client cuts the request.
  readonly signals: readonly AbortSignal[];
  readonly stop: () => Promise<void>;
}

// The scripted model API on a local port.
export function serveScriptedModelAPI(answers: readonly ScriptedAnswer[]): ScriptedModelAPI {
  const scripted = buildScriptedFetch(answers);
  const signals: AbortSignal[] = [];

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: async (request) => {
      signals.push(request.signal);

      return scripted.send(request.url, {
        method: request.method,
        headers: request.headers,
        body: await request.text(),
        signal: request.signal,
      });
    },
  });

  return {
    ...scripted,
    signals,
    baseURL: `http://127.0.0.1:${server.port}`,
    stop: () => server.stop(true),
  };
}

import { createDeploymentProvider, streamModelAnswer } from '@heynixie/model-provider';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { toSettledResult } from '@zgeoff/std';
import type { NixieModelDeps } from '../start/types.ts';
import type { JourneyTurn } from './write-journey-model.ts';

const MODEL = 'claude-haiku-5-5';
const CONTEXT_WINDOW = 200_000;

export function createJourneyResponder(turns: readonly JourneyTurn[]) {
  const requests: string[] = [];
  const left = [...turns];

  const answerRequest = async (request: Request): Promise<Response> => {
    const body = await request.text();

    const turn = left.shift();

    requests.push(body);

    const run = turn === undefined ? null : await toSettledResult(Promise.resolve(turn(body)));

    if (run?.status === 'rejected') {
      return Response.json({ type: 'error', error: { type: 'api_error' } }, { status: 503 });
    }

    const scriptedAnswer = run === null ? null : run.value;
    const answers = scriptedAnswer === null ? [] : [buildMessagesStream(scriptedAnswer)];
    const scripted = buildScriptedFetch(answers);

    return scripted.send(request.url, { method: request.method, body });
  };

  const buildDirect = (origin = 'https://model.example.test'): NixieModelDeps => ({
    providers: [
      createDeploymentProvider({
        profile: {
          api: 'anthropic-messages',
          model: MODEL,
          baseURL: origin,
          credential: { kind: 'api_key' },
          effort: 'medium',
          cacheLifetime: 'short',
        },
        contextWindow: CONTEXT_WINDOW,
      }),
    ],
    first: { choice: { provider: 'home', model: MODEL, effort: 'medium' } },
    harness: (profile) => ({
      stream: (request, signal) =>
        streamModelAnswer(
          profile,
          request,
          (url, init) => answerRequest(new Request(url, init)),
          signal,
        ),
    }),
  });

  return { answerRequest, buildDirect, requests, model: MODEL, contextWindow: CONTEXT_WINDOW };
}

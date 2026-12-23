import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { startStubServer } from '@zgeoff/testing/server';
import type { StubServer } from '@zgeoff/testing/server';
import { readModelToolResult } from '../read-model-tool-result.ts';

export interface ToolCall {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}

interface HeldAnswer {
  // Resolves when the request arrives.
  readonly arrived: Promise<void>;
  readonly release: () => void;
}

export interface TurnModel extends Pick<StubServer, 'url' | 'requests'> {
  // The model settings of nixie start, pointed at this server.
  readonly env: Readonly<Record<string, string>>;

  // Leaves the next request for the last answer open until the test releases it.
  readonly holdLastAnswer: () => HeldAnswer;
}

export interface TurnModelOptions {
  // Calls the tool only for a request that holds these words, and gives any other the last answer.
  readonly callsFor?: string;
}

const CALL_ID = 'toolu_1';

interface Hold {
  readonly arrived: PromiseWithResolvers<void>;
  readonly gate: PromiseWithResolvers<void>;
}

// Serves the model's API for turns of one tool call, and refuses any other request. It answers by
// whether a request holds the call's result, so a turn that nixie repeats after a restart gets the
// same answers. It writes the key files in folder.
export async function startTurnModel(
  folder: string,
  call: ToolCall,
  lastAnswer: string,
  options: TurnModelOptions = {},
): Promise<TurnModel> {
  const hold: { next: Hold | null } = { next: null };
  const keyPath = join(folder, 'model.key');
  const tokenPath = join(folder, 'impd.token');

  await writeFile(keyPath, 'fern-key');
  await writeFile(tokenPath, 'unused');

  const server = startStubServer(async (request) => {
    const path = new URL(request.url).pathname;

    if (request.method !== 'POST' || path !== '/v1/messages') {
      return new Response(
        `the turn model answers only POST /v1/messages, and got ${request.method} ${path}`,
        { status: 404 },
      );
    }

    const body = await request.text();

    const hasResult = readModelToolResult(body, CALL_ID) !== null;
    const held = hold.next;

    if (hasResult && held !== null) {
      hold.next = null;

      held.arrived.resolve();

      await held.gate.promise;
    }

    const isAnswered = hasResult || !body.includes(options.callsFor ?? '');

    const answer = isAnswered
      ? { blocks: [{ type: 'text' as const, text: lastAnswer }], stopReason: 'end_turn' }
      : {
          blocks: [{ type: 'tool_use' as const, id: CALL_ID, ...call }],
          stopReason: 'tool_use',
        };

    return buildScriptedFetch([buildMessagesStream(answer)]).send(request.url, {
      method: 'POST',
      body,
    });
  });

  return {
    url: server.url,
    requests: server.requests,
    env: {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: server.url,
      NIXIE_LOCAL_ORIGINS: new URL(server.url).origin,
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: keyPath,
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: tokenPath,
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    },
    holdLastAnswer: () => {
      const held: Hold = {
        arrived: Promise.withResolvers<void>(),
        gate: Promise.withResolvers<void>(),
      };

      hold.next = held;

      return { arrived: held.arrived.promise, release: held.gate.resolve };
    },
  };
}

import type { JsonObject } from '@heynixie/kernel';
import type {
  AnswerBlock,
  FailureKind,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  ModelUsage,
  Stop,
} from '../../types.ts';

export interface ScriptedToolUse {
  readonly name: string;
  readonly input: JsonObject;

  // The tool use's ID, for a provider that numbers its tool uses afresh in each answer. Left out,
  // each tool use of the script gets one of its own.
  readonly id?: string;
}

// One answer of the script. A gate holds the stream after its first delta until the test opens it,
// so a test can interrupt or stop a request mid-stream.
export interface ScriptedReply {
  // What the model thought first, with the signature that its provider asks to have back.
  readonly reasoning?: readonly Extract<AnswerBlock, { readonly type: 'reasoning' }>[];
  readonly text?: string;
  readonly toolUses?: readonly ScriptedToolUse[];
  readonly stop?: Stop;
  readonly usage?: ModelUsage;
  readonly fail?: {
    readonly error: FailureKind;
    readonly detail: string;
    readonly isFree?: true;

    // When the provider takes requests again, as it says itself.
    readonly retryAtMs?: number;
  };
  readonly gate?: Promise<void>;

  // Answers only a request this accepts, so threads that run at once each get their own reply.
  readonly when?: (request: ModelRequest) => boolean;
}

export interface ScriptedProvider {
  readonly provider: ModelProvider;

  // Every request the loop sent, in order.
  readonly requests: ModelRequest[];
  readonly push: (...replies: readonly ScriptedReply[]) => void;
  readonly hold: (reply: ScriptedReply) => {
    readonly entered: Promise<void>;
    readonly release: () => void;
  };

  // How many replies no request has taken yet.
  readonly countLeft: () => number;
}

interface Script {
  readonly queue: ScriptedReply[];
  readonly requests: ModelRequest[];
  toolUseCount: number;
}

// A model that answers from a script, for tests only. It streams each answer's text word by word,
// and answers a request past the end of the script as a failure, so a test that sends one request
// too many sees it.
export function buildScriptedProvider(replies: readonly ScriptedReply[] = []): ScriptedProvider {
  const script: Script = { queue: [...replies], requests: [], toolUseCount: 0 };

  return {
    provider: { stream: (request, signal) => streamScriptedReply(script, request, signal) },
    requests: script.requests,
    push: (...more) => {
      script.queue.push(...more);
    },
    hold: (reply) => {
      const entered = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();

      script.queue.push({
        ...reply,
        gate: gate.promise,
        when: (request) => {
          if (reply.when?.(request) === false) {
            return false;
          }

          entered.resolve();

          return true;
        },
      });

      return { entered: entered.promise, release: gate.resolve };
    },
    countLeft: () => script.queue.length,
  };
}

async function* streamScriptedReply(
  script: Script,
  request: ModelRequest,
  signal: AbortSignal,
): AsyncGenerator<ModelEvent> {
  script.requests.push(request);

  const replyIndex = script.queue.findIndex((candidate) => candidate.when?.(request) ?? true);
  const [reply] = replyIndex === -1 ? [] : script.queue.splice(replyIndex, 1);

  if (reply === undefined) {
    yield { kind: 'failed', error: 'unknown', detail: 'the script has no reply left' };

    return;
  }

  const words = (reply.text ?? '').split(/(?<= )/u).filter((word) => word !== '');

  for (const [index, word] of words.entries()) {
    signal.throwIfAborted();
    yield { kind: 'text-delta', text: word };

    if (index === 0 && reply.gate !== undefined) {
      await waitOrAbort(reply.gate, signal);
    }
  }

  if (words.length === 0 && reply.gate !== undefined) {
    await waitOrAbort(reply.gate, signal);
  }

  signal.throwIfAborted();

  if (reply.fail !== undefined) {
    yield {
      kind: 'failed',
      error: reply.fail.error,
      detail: reply.fail.detail,
      ...(reply.fail.isFree === undefined ? {} : { isFree: reply.fail.isFree }),
      ...(reply.fail.retryAtMs === undefined ? {} : { retryAtMs: reply.fail.retryAtMs }),
      ...(reply.usage === undefined ? {} : { usage: reply.usage }),
    };

    return;
  }

  const content: AnswerBlock[] = [...(reply.reasoning ?? [])];

  if (reply.text !== undefined) {
    content.push({ type: 'text', text: reply.text });
  }

  for (const toolUse of reply.toolUses ?? []) {
    script.toolUseCount += 1;

    content.push({
      type: 'tool-use',
      id: toolUse.id ?? `call-${script.toolUseCount}`,
      name: toolUse.name,
      input: { ...toolUse.input },
    });
  }

  yield {
    kind: 'answer',
    message: {
      role: 'assistant',
      content,
      source: { provider: 'scripted', api: 'scripted', model: 'scripted' },
    },
    stop: reply.stop ?? ((reply.toolUses ?? []).length > 0 ? 'tool_uses' : 'end'),
    ...(reply.usage === undefined ? {} : { usage: reply.usage }),
  };
}

async function waitOrAbort(gate: Promise<void>, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();

  const aborted = Promise.withResolvers<void>();

  const onAbort = (): void => {
    aborted.resolve();
  };

  signal.addEventListener('abort', onAbort, { once: true });

  try {
    await Promise.race([gate, aborted.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }

  signal.throwIfAborted();
}

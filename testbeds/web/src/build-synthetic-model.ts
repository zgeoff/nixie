import type { ModelEvent, ModelMessage, ModelProvider, ModelRequest } from '@heynixie/model-loop';

export interface SyntheticModelOptions {
  // the pause between two streamed words, so a browser sees the reply arrive
  readonly wordDelayMs: number;
}

// A model for proving the client by hand and in a browser, with no provider traffic. It answers
// the owner's newest message by rule: "note: <title>" writes a note through the notebook tool,
// "fail" fails the request, "slow" streams a long reply, and anything else is read back.
export function buildSyntheticModel(options: SyntheticModelOptions): ModelProvider {
  return { stream: (request, signal) => streamAnswer(request, signal, options) };
}

async function* streamAnswer(
  request: ModelRequest,
  signal: AbortSignal,
  options: SyntheticModelOptions,
): AsyncGenerator<ModelEvent> {
  const last = request.messages.at(-1);
  const plan = pickAnswer(last);

  if (plan.kind === 'fail') {
    yield {
      kind: 'failed',
      error: 'invalid_request',
      detail: 'the synthetic model fails on request',
    };

    return;
  }

  if (plan.kind === 'call') {
    yield {
      kind: 'answer',
      message: {
        role: 'assistant',
        content: [
          { type: 'call', id: crypto.randomUUID(), name: 'notebook_write', input: plan.input },
        ],
        source: { provider: 'synthetic', api: 'synthetic', model: 'synthetic' },
      },
      stop: 'calls',
    };

    return;
  }

  for (const word of plan.text.split(/(?<= )/u)) {
    await waitOrAbort(options.wordDelayMs, signal);

    yield { kind: 'text-delta', text: word };
  }

  yield {
    kind: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: plan.text }],
      source: { provider: 'synthetic', api: 'synthetic', model: 'synthetic' },
    },
    stop: 'end',
  };
}

type Answer =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'call';
      readonly input: {
        readonly title: string;
        readonly body: string;
        readonly tags: readonly string[];
        readonly isPrivate: boolean;
      };
    }
  | { readonly kind: 'fail' };

function pickAnswer(last: ModelMessage | undefined): Answer {
  if (last === undefined) {
    return { kind: 'text', text: 'Nothing to answer.' };
  }

  if (last.role === 'result') {
    return {
      kind: 'text',
      text: last.isError
        ? `The notebook did not take it: ${last.text}`
        : 'I wrote that note in the notebook.',
    };
  }

  if (last.role !== 'user') {
    return { kind: 'text', text: 'Nothing to answer.' };
  }

  const text = last.text.trim();
  const note = /^note:\s*(?<title>.+)$/isu.exec(text);
  const title = note?.groups?.['title'];

  if (title !== undefined) {
    return { kind: 'call', input: { title, body: title, tags: [], isPrivate: false } };
  }

  if (text.toLowerCase() === 'fail') {
    return { kind: 'fail' };
  }

  if (text.toLowerCase() === 'slow') {
    return { kind: 'text', text: 'This reply streams one word at a time, '.repeat(40) };
  }

  return {
    kind: 'text',
    text: `You wrote: **${text}**\n\nThis reply comes from a synthetic test model, so it only reads your words back.`,
  };
}

async function waitOrAbort(delayMs: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();

  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, delayMs);

    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

  signal.throwIfAborted();
}

import type { LoopHostFrame, ModelAnswer, ModelCallUsage } from '@heynixie/wire/loop';
import { jsonObjectSchema } from '@heynixie/wire/loop';

export type StubGuestReply =
  | {
      readonly text: string;
      readonly gate?: () => Promise<void>;

      // the reason the turn's last call stopped, as an interrupted turn reports one other than
      // end_turn
      readonly stopReason?: string | null;

      // the guest reports the call's usage before the gate opens
      readonly usage?: ModelCallUsage;

      readonly isReasoningLast?: boolean;
    }
  | {
      readonly toolUse: {
        readonly name: string;
        readonly input: Readonly<Record<string, unknown>>;
      };
    }
  | { readonly overflow: 'blocking_limit' | 'prompt_too_long' }
  | { readonly modelAuthRefusal: string }
  | { readonly failure: string; readonly usage?: ModelCallUsage };

export type StubRequest = Extract<LoopHostFrame, { type: 'request' }>;

export async function runStubGuestTurn(
  frame: StubRequest,
  reply: StubGuestReply,
  contextSize: number | null,
): Promise<ModelAnswer> {
  if ('overflow' in reply) {
    return { type: 'failed', error: 'overflow', detail: reply.overflow };
  }

  if ('modelAuthRefusal' in reply) {
    return { type: 'failed', error: 'auth', detail: reply.modelAuthRefusal };
  }

  if ('failure' in reply) {
    return {
      type: 'failed',
      error: 'guest',
      detail: reply.failure,
      ...(reply.usage ? { usage: reply.usage } : {}),
    };
  }

  const source = { provider: 'anthropic', api: frame.profile.api, model: frame.profile.model };

  const usage = ('usage' in reply ? reply.usage : undefined) ?? {
    uncachedInputTokens: contextSize ?? 10,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 1,
  };

  if ('toolUse' in reply) {
    const name = reply.toolUse.name;
    const input = jsonObjectSchema.parse(reply.toolUse.input);

    return {
      type: 'answer',
      stop: 'calls',
      usage,
      message: {
        role: 'assistant',
        source,
        content: [{ type: 'call', id: `test-${String(frame.request)}`, name, input }],
      },
    };
  }

  await reply.gate?.();

  return {
    type: 'answer',
    stop: reply.stopReason === 'max_tokens' ? 'output_cap' : 'end',
    usage,
    message: { role: 'assistant', source, content: [{ type: 'text', text: reply.text }] },
  };
}

import type {
  LoopHostFrame,
  ModelAnswer,
  ModelCallUsage,
  ToolDeclaration,
} from '@heynixie/wire/loop';
import { jsonObjectSchema } from '@heynixie/wire/loop';

interface StubToolUse {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}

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
      readonly toolUse: StubToolUse;
      readonly onTools?: (tools: readonly ToolDeclaration[]) => void;
    }
  | { readonly toolUses: readonly [StubToolUse, ...StubToolUse[]] }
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

  if ('toolUse' in reply || 'toolUses' in reply) {
    if ('toolUse' in reply) {
      reply.onTools?.(frame.input.tools);
    }

    const calls = 'toolUse' in reply ? [reply.toolUse] : reply.toolUses;
    const id = `test-${String(frame.request)}`;

    return {
      type: 'answer',
      stop: 'calls',
      usage,
      message: {
        role: 'assistant',
        source,
        content: calls.map((call, index) => ({
          type: 'call' as const,
          id: index === 0 ? id : `${id}-${String(index)}`,
          name: call.name,
          input: jsonObjectSchema.parse(call.input),
        })),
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

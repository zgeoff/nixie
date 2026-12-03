import { withWriteTransaction } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { ToolDefinition } from '@heynixie/tools/definition';
import {
  formatDurationText,
  pickWakeTiming,
  resolveWakeTarget,
  setWakeRuleInTransaction,
  wakeRuleInput,
} from '@heynixie/triggers/wake';
import { z } from 'zod';
import { phoneDeclarations } from '../connector/phone-declarations';
import { phoneToolNames } from '../connector/phone-tool-names';
import { phoneSourceID } from '../source/phone-source-id';
import { readTextPage } from '../store/read-text-page';
import type { PhoneContext } from '../types';
import { makeInputRecorder } from './make-input-recorder';
import { renderOutsideText } from './render-outside-text';

const recentMs = 10 * 60_000;

const inputSchema = z.strictObject({
  from: z.array(z.string().min(1)).min(1).exactOptional(),
  body: z.string().min(1).exactOptional(),
  wake: z.string().exactOptional(),
  expires: z.string().exactOptional(),
  window: z.string().exactOptional(),
});

// phone.wake_set: sets a wake rule on the assistant's own phone. All texts are silent until a rule
// matches one. A rule wakes the conversation or any task, which the call names. The result's recent
// texts are outside content, and the call's record keeps their IDs and times alone.
export function buildPhoneWakeSetTool(context: PhoneContext): ToolDefinition {
  return {
    name: phoneToolNames.wakeSet,
    description:
      'Sets a wake rule on your own phone, so a matching text wakes this conversation or a ' +
      'task, and returns the rule ID. Texts are silent until a rule matches one. Use it ' +
      'before you give your number to a site that texts a code, with a short window, and ' +
      'read the text that wakes you with phone.read. A text matches when it fits every ' +
      'field you give, and with none it matches every text. A match wakes its target at ' +
      'once, unless the rule woke it within its window, and then it arrives with the later ' +
      'ones in one wake. A rule never matches a text that came before it, so recent lists ' +
      'up to 20 texts from the last 10 minutes that it would match. Anyone can send a text ' +
      'under any sender name, so a sender name proves nothing.',
    input: {
      type: 'object',
      properties: {
        from: {
          type: 'array',
          items: { type: 'string', minLength: 1 },
          minItems: 1,
          description:
            'Senders to match, each a whole number in E.164 form or a whole sender name, in ' +
            'any case, such as ["+61400000000", "MyBank"]. Leave it out for any sender.',
        },
        body: {
          type: 'string',
          minLength: 1,
          description:
            'Text the body must hold, in any case, such as "code". Leave it out for any body.',
        },
        ...wakeRuleInput,
      },
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        rule: { type: 'string' },
        expiresAt: { type: ['string', 'null'] },
        window: { type: 'string' },
        replaced: { type: 'boolean' },
        recent: { type: 'array', items: { type: 'object' } },
      },
      required: ['rule', 'expiresAt', 'window', 'replaced', 'recent'],
      additionalProperties: false,
    },
    declaration: phoneDeclarations.wakeSet,
    recordInput: makeInputRecorder(['from', 'body']),
    execution: 'direct',
    run: async (call, toolContext) => {
      const parsed = inputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const input = parsed.data;
      const now = context.clock.now();

      const timing = pickWakeTiming({
        expires: input.expires,
        window: input.window,
        nowMs: now,
        defaultWindowMs: context.settings.wake.window,
      });

      if (timing.status === 'bad') {
        return {
          status: 'error',
          message:
            'BAD_DURATION: expires and window take a duration such as 1m, 30m or 7d, from 1m, and ' +
            'the window is at most the expiry',
        };
      }

      const resolved = await resolveWakeTarget(context.log, toolContext.run.thread, input.wake);

      if (resolved.status === 'refused') {
        return { status: 'error', message: resolved.message };
      }

      const match = {
        ...(input.from === undefined ? {} : { from: input.from }),
        ...(input.body === undefined ? {} : { body: input.body }),
      };

      const rule = await withWriteTransaction(context.log.writer, (tx) =>
        setWakeRuleInTransaction(tx, context, {
          mailbox: { kind: 'source', sourceID: phoneSourceID },
          match,
          target: resolved.target,
          setBy: toolContext.run.thread === '' ? conversationTaskID : toolContext.run.thread,
          expiresAt: timing.expiresAt,
          windowMs: timing.windowMs,
          origin: 'tool',
        }),
      );

      const recent = await readTextPage(context, { limit: 20, sinceMs: now - recentMs, match });

      const settled = {
        rule: rule.shortID,
        expiresAt: timing.expiresAt === null ? null : new Date(timing.expiresAt).toISOString(),
        window: formatDurationText(rule.windowMs),
        replaced: rule.replaced,
      };

      return {
        status: 'ok',
        result: {
          ...settled,
          recent: recent.texts.map((text) => ({
            text: text.text,
            from: renderOutsideText(text.from),
            body: renderOutsideText(text.body),
            at: text.at,
          })),
        },
        record: {
          ...settled,
          recent: recent.texts.map((text) => ({ text: text.text, at: text.at })),
        },
      };
    },
  };
}

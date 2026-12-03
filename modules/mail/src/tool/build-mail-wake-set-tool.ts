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
import { mailDeclarations } from '../connector/mail-declarations';
import { mailToolNames } from '../connector/mail-tool-names';
import { mailMailbox } from '../source/mail-wake-source';
import { readMailPage } from '../store/read-mail-page';
import type { MailToolContext } from '../types';
import { renderOutsideText } from './render-outside-text';

const recentMs = 10 * 60_000;
const addressPattern = String.raw`^(@[^@\s]+\.[^@\s]+|[^@\s]+@[^@\s]+\.[^@\s]+)$`;

const inputSchema = z.strictObject({
  from: z.array(z.string()).exactOptional(),
  subject: z.string().exactOptional(),
  thread: z.string().exactOptional(),
  wake: z.string().exactOptional(),
  expires: z.string().exactOptional(),
  window: z.string().exactOptional(),
});

// mail.wake_set: sets a wake rule on the assistant's own mailbox. All mail is silent until a rule
// matches it. A rule wakes the conversation or any task, which the call names.
export function buildMailWakeSetTool(context: MailToolContext): ToolDefinition {
  return {
    name: mailToolNames.wakeSet,
    description:
      'Sets a wake rule on your own mailbox, so a matching mail wakes this conversation or a ' +
      'task, and returns the rule ID. Mail is silent until a rule matches it. Use it before ' +
      'you give your address to a site that mails a code, with a short window, or when you ' +
      'wait for a reply. A mail matches when it fits every field you give, and with none it ' +
      'matches every mail. A match wakes its target at once, unless the rule woke it within ' +
      'its window, and then it arrives with the later ones in one wake. A rule never matches ' +
      'mail that came before it, so recent lists up to 20 mails from the last 10 minutes ' +
      'that it would match.',
    input: {
      type: 'object',
      properties: {
        from: {
          type: 'array',
          items: { type: 'string', pattern: addressPattern },
          minItems: 1,
          description:
            'Senders to match, as addresses or as @domain for every address of one domain, ' +
            'such as ["sam@example.org", "@shop.example"]. Leave it out for any sender.',
        },
        subject: {
          type: 'string',
          minLength: 1,
          description:
            'Text the subject must hold, in any case, such as "verify". Leave it out for any ' +
            'subject.',
        },
        thread: {
          type: 'string',
          description: 'A thread ID to match, as mail.list shows it. Leave it out for any thread.',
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
    declaration: mailDeclarations.wakeSet,
    execution: 'direct',
    run: async (call, toolContext) => {
      const parsed = inputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: `BAD_ADDRESS: ${z.prettifyError(parsed.error)}` };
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

      const expiresAt = timing.expiresAt;

      const match = {
        ...(input.from === undefined ? {} : { from: input.from }),
        ...(input.subject === undefined ? {} : { subject: input.subject }),
        ...(input.thread === undefined ? {} : { thread: input.thread }),
      };

      const rule = await withWriteTransaction(context.log.writer, (tx) =>
        setWakeRuleInTransaction(tx, context, {
          mailbox: mailMailbox,
          match,
          target: resolved.target,
          setBy: toolContext.run.thread === '' ? conversationTaskID : toolContext.run.thread,
          expiresAt,
          windowMs: timing.windowMs,
          origin: 'tool',
        }),
      );

      const recent = await readMailPage(context, {
        limit: 20,
        sinceMs: now - recentMs,
        match,
      });

      const recentMails = recent.mails.map((mail) => ({
        message: mail.message,
        thread: mail.thread,
        from: mail.from,
        subject: mail.subject,
        at: mail.at,
        unread: mail.unread,
      }));

      const settled = {
        rule: rule.shortID,
        expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
        window: formatDurationText(rule.windowMs),
        replaced: rule.replaced,
      };

      return {
        status: 'ok',
        result: {
          ...settled,
          recent: recentMails.map((mail) => ({
            ...mail,
            from: renderOutsideText(mail.from),
            subject: renderOutsideText(mail.subject),
          })),
        },
        record: { ...settled, recent: recentMails },
      };
    },
  };
}

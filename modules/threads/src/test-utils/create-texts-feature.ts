import { defineFeature, field } from '@heynixie/kernel';
import { z } from 'zod';
import { messages } from '../messages.ts';
import { messageType } from '../messages/message-type.ts';
import { wakeRules } from '../wake-rules.ts';

export interface HeardText {
  readonly id: string;
  readonly atMs: number;
  readonly number: string;
  readonly words: string;
}

const arrivedText = z.object({
  ruleIDs: z.array(z.string()),
  number: field.outsideText(),
  words: field.outsideText(),
});

const textMatch = z.object({ words: z.string() });

export const textArrived = messageType({ value: arrivedText });

// A source like a phone, which matches by the words of a text. It keeps no place: what it already
// heard is in the log.
export function createTextsFeature(readTexts: () => readonly HeardText[]) {
  const kit = defineFeature<object>()({
    name: 'texts',
    subjects: { text: { shortIDPrefix: 't' } },
    migrations: [],
    uses: {
      threads: messages({ arrived: textArrived }),
      rules: wakeRules({ match: textMatch }),
    },
  });

  const threads = kit.uses.threads;
  const rules = kit.uses.rules;

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'texts',
        version: '1',
        kinds: ['texts.kept'],
        reset: async () => {},
        apply: async () => {},
        forget: async () => {},
      }),
    ],
    workers: [
      kit.worker({
        name: 'poll',
        everyMs: 30_000,
        work: async (context) => {
          await context.write(async (tx) => {
            for (const text of readTexts()) {
              const subject = { type: 'texts.text', id: text.id } as const;

              const state = await tx.readSubjectState(subject);

              if (state !== 'unknown') {
                continue;
              }

              await tx.append({
                kind: 'texts.kept',
                subject,
                payload: { number: text.number, words: text.words },
              });

              const wakes = await rules.resolveWakes(tx.wired, {
                atMs: text.atMs,
                fits: (match) => text.words.includes(match.words),
              });

              for (const wake of wakes) {
                await threads.deliver(tx.wired, wake.threadID, 'arrived', {
                  key: text.id,
                  value: { ruleIDs: [...wake.ruleIDs], number: text.number, words: text.words },
                  copies: [subject],
                  wake: wake.wake,
                });
              }
            }
          });
        },
      }),
    ],
  });

  return { feature, rules };
}

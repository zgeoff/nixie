import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { refuse } from '../../authoring/refuse.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';

export interface MailIntent {
  readonly to: string;
  readonly text: string;
}

// A feature for the kernel operations' tests whose mail.post sends outside: its impact names the
// address as a destination, the address is editable, and the send records each delivery in the list
// it is given. An address at blocked.test is refused, with a sentence for the user.
export function buildTestMail(delivered: MailIntent[]) {
  const kit = defineFeature<object>()({ name: 'mail', subjects: {}, migrations: [] });

  const post = kit.operation({
    description: 'Posts a note to an address.',
    input: z.object({ to: z.string().min(1), text: z.string() }),
    output: z.null(),
    refusal: z.object({ blocked: z.string() }),
    describeRefusal: (refusal) => `${refusal.blocked} takes no mail from nixie.`,
    impact: (input) => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'email', id: input.to }],
      widensAccess: false,
    }),
    describe: (input) => ({
      sentence: `Post a note to ${input.to}.`,
      fields: [{ label: 'To', value: input.to, edit: { path: ['to'], kind: 'text' } }],
    }),
    apply: (tx, input) => {
      if (input.to.endsWith('@blocked.test')) {
        return Promise.resolve(refuse({ blocked: input.to }));
      }

      tx.send({ to: input.to, text: input.text });

      return Promise.resolve(done(null));
    },
    send: {
      intent: z.object({ to: z.string(), text: z.string() }),
      retry: { kind: 'never' },
      attempt: (intent) => {
        delivered.push(intent);

        return Promise.resolve(null);
      },
      record: () => Promise.resolve(),
    },
  });

  return kit.feature({ operations: { 'mail.post': post } });
}

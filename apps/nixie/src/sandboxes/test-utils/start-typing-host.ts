import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { z } from 'zod';

const SIGN_IN = z.object({ password: z.string() });

// Keeps a password for https://shop.test and types it into the shop's page, on the real kernel.
export async function startTypingHost(alsoKnown: readonly string[]) {
  const service = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set(alsoKnown) });

  // what runs while the value is on the page
  const page: { work: () => void } = { work: () => {} };

  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: {},
    migrations: [],
    uses: {
      passwords: secrets.use({
        type: 'password',
        sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
      }),
    },
  });

  const passwords = kit.uses.passwords;

  const signIn = kit.operation({
    description: 'Signs in at the shop.',
    input: SIGN_IN,
    output: z.null(),
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [{ kind: 'host', id: 'shop.test' }],
      price: null,
      uses: [],
    }),
    describe: () => ({ sentence: 'Sign in at the shop.', fields: [] }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: SIGN_IN,
      retry: { kind: 'never' },
      attempt: async (intent, context) => {
        const fields = [{ control: 'E4', secret: passwords.seal(intent.password) }];
        const request = { attempt: context, tab: 't1', fields, submit: 'E9' };

        const report = await service.unsealing.fillPage(request, async (fill) => {
          const stays = Promise.withResolvers<undefined>();

          const opening = await fill.open({
            origin: 'https://shop.test',
            controls: [{ control: 'E4', origin: 'https://shop.test', depth: 0 }],
            left: stays.promise,
            secretGone: stays.promise,
          });

          if (opening.kind === 'stopped') {
            throw new Error('nixie typed nothing');
          }

          page.work();

          return { kind: 'filled', hasFilled: true, page: { text: '' } };
        });

        return report.kind;
      },
      record: (_tx, _intent, outcome) => {
        const answer = outcome.kind === 'done' ? done(null) : undefined;

        return Promise.resolve(answer);
      },
    },
  });

  const host = await startTestHost({
    features: [kit.feature({ operations: { 'shed.sign-in': signIn } })],
    services: [service],
    workers: 'running',
  });

  return {
    service,

    // Reads something while the password is on the page.
    readWhileTyped: async <T>(value: string, read: () => T): Promise<T> => {
      const answer = Promise.withResolvers<T>();

      page.work = () => {
        answer.resolve(read());
      };

      const kept = await host.host.writePorts((wired) =>
        passwords.put({ wired }, { value, label: 'the shop' }),
      );

      await host.capability().actByName('shed.sign-in', { password: kept.ref }, {});

      return answer.promise;
    },
  };
}

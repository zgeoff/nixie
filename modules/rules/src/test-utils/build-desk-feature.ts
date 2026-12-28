import { defineFeature, done, field } from '@heynixie/kernel';
import { z } from 'zod';

interface DeskPorts {
  // Each mail that went out, in order, with one entry for each try.
  readonly tried: string[];

  // Each command that ran, in order.
  readonly ran: string[];

  // How many tries fail before one goes through.
  readonly outage: { failures: number };
}

const CHANGES = { changesData: true, undoable: false, widensAccess: false } as const;

// A desk that runs commands, prints, clears papers away, clicks on a page, and sends mail from one of its accounts through a
// provider. Each argument is pinned in one of the three ways.
export function buildDeskFeature(ports: DeskPorts) {
  const kit = defineFeature<object>()({
    name: 'desk',
    subjects: {
      account: { shortIDPrefix: 'acc', forget: 'plain' },
      line: { shortIDPrefix: 'lin', forget: 'plain' },

      // What the work of an agent added to the desk ends with.
      agent: { shortIDPrefix: 'agt', forget: 'plain' },
    },
    migrations: [],
  });

  const addAccount = kit.operation({
    description: 'Adds a mail account.',
    input: z.object({}),
    output: z.object({ account: field.id('desk.account') }),
    impact: () => ({ ...CHANGES, destinations: [] }),
    describe: () => ({ sentence: 'Add an account.', fields: [] }),
    apply: async (tx) => {
      const account = tx.newSubject('desk.account');

      await tx.append({ kind: 'desk.account-added', subject: account, clear: {} });

      return done({ account: account.id });
    },
  });

  const run = kit.operation({
    description: 'Runs a command.',
    input: z.object({ command: z.string(), folder: z.string().optional() }),
    content: [],
    pins: { command: 'first-words', folder: 'any' },
    output: z.null(),
    impact: () => ({ ...CHANGES, destinations: [], contacts: 'any' }),
    describe: (input) => ({ sentence: `Run ${input.command}`, fields: [] }),
    apply: (_tx, input) => {
      ports.ran.push(input.command);

      return done(null);
    },
  });

  const print = kit.operation({
    description: 'Prints pages, for a price.',
    input: z.object({ printer: z.string(), pages: z.int(), paper: z.string().optional() }),
    content: [],
    output: z.null(),
    impact: (input) => ({
      ...CHANGES,
      destinations: [],
      price: input.pages / 10,
    }),
    describe: (input) => ({ sentence: `Print ${String(input.pages)} pages`, fields: [] }),
    apply: () => done(null),
  });

  const click = kit.operation({
    description: 'Clicks at a point of a page.',
    input: z.object({ host: z.string(), x: z.int(), y: z.int() }),
    content: ['host'],
    pins: { x: 'any', y: 'any' },
    output: z.null(),
    impact: (input) => ({
      ...CHANGES,
      destinations: [{ kind: 'host', id: input.host }],
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Click on ${input.host}`, fields: [] }),
    apply: (tx, input) => tx.send({ name: input.host }),
    send: {
      intent: z.object({ name: z.string() }),
      attempt: () => Promise.resolve(null),
      retry: { kind: 'never' },
      record: (_tx, _intent, outcome) => {
        const result = outcome.kind === 'done' ? done(null) : undefined;

        return Promise.resolve(result);
      },
    },
  });

  const mail = kit.operation({
    description: 'Sends a mail.',
    input: z.object({
      to: z.string(),
      from: field.id('desk.account'),
      provider: z.string().optional(),
      body: z.string().optional(),

      // The open line it goes over, which has no event, so no short ID.
      line: z.string().optional(),
    }),
    content: ['from', 'provider', 'body', 'line'],
    output: z.null(),
    impact: (input) => ({
      ...CHANGES,
      destinations: [{ kind: 'address', id: input.to }],
      contacts: [`https://${input.provider ?? 'api.post.example'}`],
      uses: [
        { type: 'desk.account', id: input.from },
        ...(input.line === undefined ? [] : [{ type: 'desk.line', id: input.line } as const]),
      ],
      price: 0,
    }),
    describe: (input) => ({
      sentence: `Send a mail to ${input.to}`,
      fields: [{ label: 'Text', value: input.body ?? '', edit: { kind: 'text', path: ['body'] } }],
    }),
    apply: (tx, input) => tx.send({ name: input.to }),
    send: {
      intent: z.object({ name: z.string() }),
      attempt: (intent) => {
        ports.tried.push(intent.name);

        if (ports.outage.failures > 0) {
          ports.outage.failures -= 1;

          return Promise.reject(new Error('the provider did not answer'));
        }

        return Promise.resolve(null);
      },
      retry: { kind: 'repeatable' },
      record: (_tx, _intent, outcome) => {
        const result = outcome.kind === 'done' ? done(null) : undefined;

        return Promise.resolve(result);
      },
    },
  });

  const clear = kit.operation({
    description: 'Clears papers away, for a price. A call shreds them or files them.',
    input: z.object({ does: z.enum(['shred', 'file']), price: z.number().nullable() }),
    effects: ['desk.shred', 'desk.file'],
    content: [],
    output: z.null(),
    impact: (input) => ({
      ...CHANGES,
      destinations: [],
      effects: [`desk.${input.does}`],
      price: input.price,
    }),
    describe: (input) => ({ sentence: `${input.does} the papers`, fields: [] }),
    apply: () => done(null),
  });

  // The log takes no kind that nothing reads.
  const accounts = kit.projection({
    name: 'accounts',
    version: 1,
    kinds: ['desk.account-added'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  return kit.feature({
    projections: [accounts],
    operations: {
      'desk.add-account': addAccount,
      'desk.run': run,
      'desk.click': click,
      'desk.mail': mail,
      'desk.print': print,
      'desk.clear': clear,
    },
  });
}

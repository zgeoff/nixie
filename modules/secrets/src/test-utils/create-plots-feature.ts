import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import { secrets } from '../service/secrets.ts';
import type { BeginSignIn, SignInOptions } from '../sign-in/types.ts';

interface PlotsScope {
  readonly name: 'garden';
  readonly tables: object;
  readonly subjects: 'garden.plot' | 'garden.session';
}

export interface PlotsOptions {
  // what each hook heard, in order
  readonly heard: unknown[];

  // Runs as the feature hears that you signed in.
  readonly onKeep: { readonly work: () => void };
}

// A feature whose accounts you sign in to in your browser, at a provider that the test plays.
export function createPlotsFeature(options: PlotsOptions) {
  const hooks: Omit<SignInOptions<PlotsScope>, 'type'> = {
    onSignedIn: async (tx, signedIn) => {
      options.onKeep.work();
      options.heard.push(signedIn);

      await tx.append({
        kind: 'garden.connected',
        subject: tx.newSubject('garden.plot'),
        copies: [],
        payload: {},
      });
    },
    onFailed: (_tx, failed) => {
      options.heard.push(failed);

      return Promise.resolve();
    },
    onChanged: (_tx, changed) => {
      options.heard.push(changed);

      return Promise.resolve();
    },
  };

  const kit = defineFeature<PlotsScope['tables']>()({
    name: 'garden',
    subjects: {
      plot: { shortIDPrefix: 'plt', forget: 'plain' },
      session: { shortIDPrefix: 'ses', forget: 'plain' },
    },
    migrations: [],
    uses: {
      clients: secrets.use({
        type: 'client',
        sites: {
          origins: ['https://accounts.test'],
          methods: ['POST'],
          placement: { kind: 'client' },
        },
      }),
      accounts: secrets.signIns.use<PlotsScope>({ type: 'account', ...hooks }),
      orders: secrets.signIns.use<PlotsScope>({ type: 'order', ...hooks }),
    },
  });

  const accounts = kit.uses.accounts;
  const params = z.record(z.string(), z.string());
  const methods = z.array(z.enum(['GET', 'POST']));

  const connect = kit.operation({
    description: 'Connects a plot account.',
    input: z.object({
      type: z.enum(['accounts', 'orders']).default('accounts'),
      page: z.string().default('https://accounts.test/auth'),
      client: z.string().optional(),
      issuer: z.string().nullable().default('https://accounts.test'),
      namesNoIssuer: z.boolean().default(false),
      returnTo: z.string().default('/plots'),
      replaces: z.string().optional(),
      params: params.default({ access_type: 'offline' }),
      resource: z.string().optional(),
      within: z.string().optional(),
      site: z.string().default('https://beds.test'),
      methods: methods.default(['GET']),
    }),
    output: z.object({ signIn: z.string(), authorizeURL: z.string(), expiresAtMs: z.number() }),
    secret: { output: ['authorizeURL'] },
    impact: () => ({
      changesData: true,
      undoable: true,
      destinations: [],
      contacts: ['https://accounts.test'],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Connect a plot account.', fields: [] }),
    apply: async (tx, input) => {
      const asked: BeginSignIn = {
        provider: {
          authorizeURL: input.page,
          tokenURL: 'https://accounts.test/token',
          revokeURL: 'https://accounts.test/revoke',
          ...(input.issuer === null ? {} : { issuer: input.issuer }),
          ...(input.namesNoIssuer ? { namesNoIssuer: true } : {}),
        },
        client: {
          id: 'nixie-garden',
          ...(input.client === undefined ? {} : { secret: kit.uses.clients.seal(input.client) }),
        },
        scopes: ['openid', 'beds.read'],
        params: input.params,
        sites: {
          origins: [input.site],
          methods: input.methods,
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        returnTo: input.returnTo,
        ...(input.replaces === undefined ? {} : { replaces: input.replaces }),
        ...(input.resource === undefined ? {} : { resource: input.resource }),
        ...(input.within === undefined ? {} : { within: input.within }),
      };

      const begun = await kit.uses[input.type].begin(tx, asked);

      return done(begun);
    },
  });

  const list = kit.operation({
    description: 'Lists plot accounts.',
    input: z.object({}),
    output: z.array(z.string()),
    impact: () => ({
      changesData: false,
      widensAccess: false,
      undoable: true,
      destinations: [],
      contacts: [],
    }),
    describe: () => ({ sentence: 'List plot accounts.', fields: [] }),
    apply: async (tx) => {
      const listed = await accounts.list(tx);

      return done(listed.kept.map((account) => account.ref));
    },
  });

  return {
    accounts,
    clients: kit.uses.clients,
    feature: kit.feature({
      operations: {
        'garden.connect': connect,
        'garden.list': list,
      },
      projections: [
        kit.projection({
          name: 'plots',
          version: 1,
          kinds: ['garden.connected'],
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
          forget: () => Promise.resolve(),
        }),
      ],
    }),
  };
}

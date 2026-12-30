import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { SendRefusedError } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { listBindings } from '../binding/list-bindings.ts';
import { withSecrets } from '../sealed/with-secrets.ts';
import { secrets } from '../service/secrets.ts';
import type { SecretsService } from '../service/types.ts';
import { buildAccountAnswer } from '../test-utils/build-account-answer.ts';
import { buildIDToken } from '../test-utils/build-id-token.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { createPlotsFeature } from '../test-utils/create-plots-feature.ts';
import { openWorkWeb } from '../test-utils/open-work-web.ts';
import type { Binding } from '../types.ts';
import type { SignInReturn } from './types.ts';

async function setupTest() {
  const judged: unknown[] = [];
  const onTrade = { work: () => {} };

  // The works that the rules refuse, by the name a rule knows them by.
  const denied = new Set<string>();
  const openSessions = new Set(['laptop', 'phone']);

  const heard: unknown[] = [];

  // Each request the provider got, with its path as to.
  const formSchema = z.object({
    to: z.string(),
    grant_type: z.string().optional(),
    code: z.string().optional(),
    code_verifier: z.string().optional(),
    redirect_uri: z.string().optional(),
    refresh_token: z.string().optional(),
    token: z.string().optional(),
    resource: z.string().optional(),
    client_id: z.string(),
    client_secret: z.string().optional(),
  });

  type Form = z.output<typeof formSchema>;

  const requests: Form[] = [];
  const logged: string[] = [];

  // What the provider answers now, which a test changes.
  const provider: {
    token: (form: Form) => Promise<Response>;
    revoke: () => Promise<Response>;
  } = {
    token: () =>
      Promise.resolve(
        Response.json({
          access_token: 'access-turnip-1',
          refresh_token: 'refresh-turnip-1',
          expires_in: 3600,
        }),
      ),
    revoke: () => Promise.resolve(new Response('')),
  };

  // Runs as the feature hears that you signed in.
  const onKeep = { work: () => {} };

  const network = buildPlainNetwork({
    send: (url, init) => {
      if (url.startsWith('https://beds.test/')) {
        const token = new Headers(init.headers).get('authorization') ?? '';

        return Promise.resolve(new Response(`beds for ${token}`));
      }

      const text = typeof init.body === 'string' ? init.body : '';

      const params = new URLSearchParams(text);

      const form = formSchema.parse({ to: new URL(url).pathname, ...Object.fromEntries(params) });
      const cut = Promise.withResolvers<Response>();

      requests.push(form);

      init.signal?.addEventListener('abort', () => {
        cut.reject(new Error('the request was cut off'));
      });

      const answer = form.to === '/revoke' ? provider.revoke() : provider.token(form);

      return Promise.race([cut.promise, answer]);
    },
  });

  const latest: { service: SecretsService | null } = { service: null };

  const getLatest = (): SecretsService => {
    invariant(latest.service !== null, 'a secrets service was built');

    return latest.service;
  };

  const create = () => {
    const service = secrets.create({
      alsoKnown: new Set(),
      browsers: {
        isSessionOpen: (_wired, sessionID) => Promise.resolve(openSessions.has(sessionID)),
        sessionType: 'garden.session',
        returnURL: 'https://nixie.test/sign-in/return',
      },
    });

    latest.service = service;

    const plots = createPlotsFeature({ heard, onKeep });

    return { ...plots, service, features: [plots.feature] };
  };

  const first = create();
  const current = { parts: first };

  const testHost = await startTestHost({
    features: first.features,
    services: [first.service],
    scrubText: (text) => getLatest().scrubText(text),
    scrubPayload: (event) => getLatest().scrubPayload(event),
    log: (event, fields) => {
      logged.push(JSON.stringify([event, fields]));
    },
    network: withSecrets(network, {
      fetch: (...given) => getLatest().unsealing.fetch(...given),
      connect: (...given) => getLatest().unsealing.connect(...given),
    }),
    policy: (_wired, input) => {
      if (input.operation === 'secrets.sign-in') {
        onTrade.work();
      }

      if (input.operation.startsWith('secrets.')) {
        judged.push([input.operation, input.impact.contacts]);
      }

      return Promise.resolve({
        kind: denied.has(input.operation) ? 'deny' : 'allow',
        reason: { text: 'the test says so', credits: [] },
      });
    },
  });

  const now = { host: testHost };

  const finish = (given: Partial<SignInReturn> & Pick<SignInReturn, 'state'>) =>
    getLatest().finishSignIn({
      sessionID: 'laptop',
      code: 'code-of-the-return-1',
      error: null,
      issuer: 'https://accounts.test',
      ...given,
    });

  const connect = async (input: object = {}, sessionID = 'laptop') => {
    const begun = await now.host
      .capability(undefined, { cause: [{ type: 'garden.session', id: sessionID }] })
      .actByName('garden.connect', input, {});

    invariant(begun.kind === 'done', `the sign-in did not begin: ${JSON.stringify(begun)}`);

    const value = z
      .object({ signIn: z.string(), authorizeURL: z.string(), expiresAtMs: z.number() })
      .parse(begun.value);

    const params = new URL(value.authorizeURL).searchParams;

    return { ...value, actionID: begun.actionID, params, state: params.get('state') ?? '' };
  };

  const list = () => now.host.host.readPorts((wired) => current.parts.accounts.list({ wired }));

  const restartWith = async (how: 'restart' | 'crash') => {
    const next = create();

    current.parts = next;

    now.host = await now.host[how](next.features, [next.service]);
  };

  return {
    now,
    openSessions,
    judged,
    denied,
    heard,
    requests,
    logged,
    provider,
    onKeep,
    onTrade,
    finish,
    connect,
    list,
    restartWith,
    parts: () => current.parts,

    // A kept sign-in of one account at the provider, as you leave it once you came back.
    signInAs: async (subject: string, refreshToken?: string) => {
      const before = provider.token;

      provider.token = () => Promise.resolve(buildAccountAnswer(subject, refreshToken));

      const begun = await connect();

      await finish({ state: begun.state });

      provider.token = before;

      const signedIn = z.object({ ref: z.string() }).parse(heard.at(-1));

      requests.length = 0;
      heard.length = 0;

      return signedIn.ref;
    },

    // Damages the one token that the log holds.
    damageToken: async () => {
      const opened = await now.host.readOpenedLog();

      const stored = opened.find((event) => event.envelope.kind === 'secrets.secret-stored');

      invariant(stored !== undefined, 'a token is kept');

      await seedDamagedPayload(now.host.store, stored.envelope.eventID);
    },
    remove: (ref: string) =>
      now.host.host.writePorts((wired) => current.parts.accounts.remove({ wired }, ref)),

    // What the site answers a request with the account's token, or why none went.
    read: async (account: string) => {
      const web = openWorkWeb(withSecrets(network, getLatest().unsealing), ['https://beds.test']);

      try {
        const reply = await web.fetch('https://beds.test/beds', {
          secret: current.parts.accounts.seal(account),
        });

        return await reply.text();
      } catch (error) {
        return `refused: ${error instanceof Error ? error.message : 'for no reason'}`;
      }
    },
    putClient: async () => {
      const added = await now.host.host.writePorts((wired) =>
        current.parts.clients.put({ wired }, { value: 'client-secret-marrow', label: 'client' }),
      );

      return added.ref;
    },
  };
}

test('it refuses a state that another device session started, and lets the right one finish', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();
  const stolen = await ctx.finish({ state: begun.state, sessionID: 'phone' });

  const heardOfStolen = [...ctx.heard];
  const sentForStolen = [...ctx.requests];

  const finished = await ctx.finish({ state: begun.state });

  expect({ stolen, heardOfStolen, sentForStolen, finished }).toStrictEqual({
    stolen: { kind: 'refused', reason: 'other-session' },
    heardOfStolen: [],
    sentForStolen: [],
    finished: { kind: 'finished', to: '/plots' },
  });
});

test.each([
  { title: 'names no issuer', issuer: null },
  { title: 'names another issuer', issuer: 'https://elsewhere.test' },
])('it refuses a return that $title, and sends its code nowhere', async (row) => {
  const ctx = await setupTest();
  const begun = await ctx.connect();
  const answer = await ctx.finish({ state: begun.state, issuer: row.issuer });

  expect({ answer, codesSent: ctx.requests.length }).toStrictEqual({
    answer: { kind: 'refused', reason: 'wrong-issuer' },
    codesSent: 0,
  });
});

test('it sends the code, the verifier of the consent URL, the secret and the registered redirect URI', async () => {
  const ctx = await setupTest();
  const client = await ctx.putClient();
  const begun = await ctx.connect({ client, resource: 'https://beds.test/tools' });

  await ctx.finish({ state: begun.state });

  const [sent] = ctx.requests;

  const challenge = new Bun.CryptoHasher('sha256')
    .update(sent?.code_verifier ?? '')
    .digest('base64url');

  expect({ sent, challenge }).toStrictEqual({
    sent: {
      to: '/token',
      grant_type: 'authorization_code',
      code: 'code-of-the-return-1',
      code_verifier: expect.any(String),
      redirect_uri: 'https://nixie.test/sign-in/return',
      resource: 'https://beds.test/tools',
      client_id: 'nixie-garden',
      client_secret: 'client-secret-marrow',
    },
    challenge: begun.params.get('code_challenge') ?? 'none',
  });
});

test('it works once for a state', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  const both = await Promise.all([
    ctx.finish({ state: begun.state }),
    ctx.finish({ state: begun.state }),
  ]);

  const later = await ctx.finish({ state: begun.state });

  expect({ both, later, sent: ctx.requests.length }).toStrictEqual({
    both: expect.arrayContaining([
      { kind: 'finished', to: '/plots' },
      { kind: 'refused', reason: 'not-found' },
    ]),
    later: { kind: 'refused', reason: 'not-found' },
    sent: 1,
  });
});

test('it hands the feature the account and what you granted, and a ref whose token works', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = (form) =>
    form.grant_type === 'authorization_code'
      ? Promise.resolve(
          Response.json({
            access_token: 'access-fern-1',
            refresh_token: 'refresh-fern-1',
            scope: 'beds.read',
            refresh_token_expires_in: 60,
            id_token: buildIDToken({
              iss: 'https://accounts.test',
              aud: 'nixie-garden',
              exp: 600,
              sub: 'fern-7',
              email: 'fern@garden.test',
            }),
          }),
        )
      : Promise.resolve(Response.json({ access_token: 'access-fern-2' }));

  await ctx.finish({ state: begun.state });

  const listed = await ctx.list();
  const read = await ctx.read(listed.kept[0]?.ref ?? '');

  expect({ heard: ctx.heard, read }).toStrictEqual({
    heard: [
      {
        signIn: begun.signIn,
        ref: listed.kept[0]?.ref,
        account: { subject: 'fern-7', email: 'fern@garden.test' },
        scopes: ['beds.read'],
        endsAtMs: 60_000,
      },
    ],
    read: 'beds for Bearer [secret removed]',
  });
});

test('it finishes a sign-in after a restart, for its own session alone', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  await ctx.restartWith('restart');

  const stolen = await ctx.finish({ state: begun.state, sessionID: 'phone' });
  const finished = await ctx.finish({ state: begun.state });

  expect({ stolen, finished }).toStrictEqual({
    stolen: { kind: 'refused', reason: 'other-session' },
    finished: { kind: 'finished', to: '/plots' },
  });
});

test('it never sends a code again after a crash, and says that the sign-in failed', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = () => new Promise(() => {});
  void ctx.finish({ state: begun.state });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.restartWith('crash');

  const again = await ctx.finish({ state: begun.state });

  await ctx.now.host.runWorker('secrets.end-sign-ins');

  expect({ again, sent: ctx.requests.length, heard: ctx.heard }).toStrictEqual({
    again: { kind: 'refused', reason: 'not-found' },
    sent: 1,
    heard: [{ signIn: begun.signIn, reason: 'provider-unreachable' }],
  });
});

test('it answers a return after 10 minutes as expired', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.now.host.clock.advance(10 * 60_000);

  const late = await ctx.finish({ state: begun.state });
  const again = await ctx.finish({ state: begun.state });

  expect({ late, again, sent: ctx.requests }).toStrictEqual({
    late: { kind: 'refused', reason: 'expired' },
    again: { kind: 'refused', reason: 'not-found' },
    sent: [],
  });
});

test('it ends the older of two sign-ins for the same site and session with no word to the feature', async () => {
  const ctx = await setupTest();
  const older = await ctx.connect();
  const onPhone = await ctx.connect({}, 'phone');
  const newer = await ctx.connect();

  const answers = [
    await ctx.finish({ state: older.state }),
    await ctx.finish({ state: onPhone.state, sessionID: 'phone' }),
    await ctx.finish({ state: newer.state }),
  ];

  expect({
    answers,
    failed: ctx.heard.filter((each) => JSON.stringify(each).includes('reason')),
  }).toStrictEqual({
    answers: [
      { kind: 'refused', reason: 'not-found' },
      { kind: 'finished', to: '/plots' },
      { kind: 'finished', to: '/plots' },
    ],
    failed: [],
  });
});

test('it ends the older sign-in of a feature for the same site, whichever type each is of', async () => {
  const ctx = await setupTest();
  const older = await ctx.connect();

  await ctx.connect({ type: 'orders' });

  const answer = await ctx.finish({ state: older.state });

  expect(answer).toStrictEqual({ kind: 'refused', reason: 'not-found' });
});

test('it sends no code when the initiating action is forgotten between return and exchange', async () => {
  const ctx = await setupTest();
  const client = await ctx.putClient();
  const begun = await ctx.connect({ client });

  const judging = Promise.withResolvers<void>();

  ctx.onTrade.work = judging.resolve;

  const finishing = ctx.finish({ state: begun.state });

  await judging.promise;

  const forgotten = await ctx.now.host
    .capability()
    .actByName('kernel.forget', { subject: { type: 'kernel.action', id: begun.actionID } }, {});

  invariant(forgotten.kind === 'done', forgotten.kind);

  const answer = await finishing;

  expect({ answer, requests: ctx.requests.length }).toStrictEqual({
    answer: { kind: 'refused', reason: 'not-found' },
    requests: 0,
  });
});

test('it keeps nothing when the initiating action was forgotten while the provider answered, and revokes the token', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = async () => {
    await ctx.now.host
      .capability()
      .actByName('kernel.forget', { subject: { type: 'kernel.action', id: begun.actionID } }, {});

    return Response.json({ access_token: 'access-turnip-1', refresh_token: 'refresh-turnip-1' });
  };

  const answer = await ctx.finish({ state: begun.state });
  const listed = await ctx.list();

  expect({ answer, kept: listed.kept, revoked: ctx.requests[1] }).toStrictEqual({
    answer: { kind: 'refused', reason: 'not-found' },
    kept: [],
    revoked: { to: '/revoke', token: 'refresh-turnip-1', client_id: 'nixie-garden' },
  });
});

test('it keeps nothing for a session that locked while the provider answered, and revokes the token', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = () => {
    ctx.openSessions.delete('laptop');

    return Promise.resolve(
      Response.json({ access_token: 'access-turnip-1', refresh_token: 'refresh-turnip-1' }),
    );
  };

  const answer = await ctx.finish({ state: begun.state });
  const listed = await ctx.list();

  expect({ answer, kept: listed.kept, revoked: ctx.requests[1] }).toStrictEqual({
    answer: { kind: 'refused', reason: 'not-kept' },
    kept: [],
    revoked: { to: '/revoke', token: 'refresh-turnip-1', client_id: 'nixie-garden' },
  });
});

test('it sends nothing for a session that is locked at the return, and finishes once it is open', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.openSessions.delete('laptop');

  const locked = await ctx.finish({ state: begun.state });

  const sentWhileLocked = ctx.requests.length;

  ctx.openSessions.add('laptop');

  const open = await ctx.finish({ state: begun.state });

  expect({ locked, sentWhileLocked, open }).toStrictEqual({
    locked: { kind: 'refused', reason: 'try-again' },
    sentWhileLocked: 0,
    open: { kind: 'finished', to: '/plots' },
  });
});

test('it keeps nothing and revokes when the feature throws as you signed in', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.onKeep.work = () => {
    throw new Error('the plots are flooded');
  };

  const answer = await ctx.finish({ state: begun.state });
  const listed = await ctx.list();

  expect({
    answer,
    kept: listed.kept,
    heard: ctx.heard,
    sent: ctx.requests.map((request) => request.to),
  }).toStrictEqual({
    answer: { kind: 'refused', reason: 'not-kept' },
    kept: [],
    heard: [{ signIn: begun.signIn, reason: 'not-kept' }],
    sent: ['/token', '/revoke'],
  });
});

test('it keeps nothing and revokes the access token for a token response with no refresh token', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = () => Promise.resolve(Response.json({ access_token: 'access-turnip-1' }));

  const answer = await ctx.finish({ state: begun.state });
  const listed = await ctx.list();

  expect({ answer, kept: listed.kept, revoked: ctx.requests[1]?.token }).toStrictEqual({
    answer: { kind: 'refused', reason: 'nothing-lasting' },
    kept: [],
    revoked: 'access-turnip-1',
  });
});

test('it revokes the lasting token of an answer that it can not read whole', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = () =>
    Promise.resolve(Response.json({ refresh_token: 'refresh-turnip-1', scope: ['beds.read'] }));

  const answer = await ctx.finish({ state: begun.state });

  expect({ answer, revoked: ctx.requests[1]?.token }).toStrictEqual({
    answer: { kind: 'refused', reason: 'provider-refused' },
    revoked: 'refresh-turnip-1',
  });
});

test('it never revokes a grant that a kept sign-in uses for an answer that it can not read whole', async () => {
  const ctx = await setupTest();

  await ctx.signInAs('fern');

  const begun = await ctx.connect();

  const claims = {
    iss: 'https://accounts.test',
    aud: 'nixie-garden',
    exp: 9_000_000_000,
    sub: 'fern',
  };

  ctx.provider.token = () =>
    Promise.resolve(
      Response.json({ refresh_token: 'refresh-fern-2', id_token: buildIDToken(claims) }),
    );

  await ctx.finish({ state: begun.state });

  expect(ctx.requests.map((request) => request.to)).toStrictEqual(['/token']);
});

test('it ends no token of a sign-in that renews one, when nobody can tell whose it is', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern');
  const begun = await ctx.connect({ replaces: ref });

  ctx.onKeep.work = () => {
    throw new Error('the plot is full');
  };

  const answer = await ctx.finish({ state: begun.state });

  expect({ answer, sent: ctx.requests.map((request) => request.to) }).toStrictEqual({
    answer: { kind: 'refused', reason: 'not-kept' },
    sent: ['/token'],
  });
});

test('it never revokes the grant of an account that another live connection reaches', async () => {
  const ctx = await setupTest();
  const first = await ctx.signInAs('fern', 'refresh-fern-1');
  const second = await ctx.signInAs('fern', 'refresh-fern-2');

  await ctx.remove(first);
  await ctx.now.host.runWorker('secrets.remove-secrets');

  const revokedWhileShared = ctx.requests.length;

  const read = await ctx.read(second);

  await ctx.remove(second);
  await ctx.now.host.runWorker('secrets.remove-secrets');

  expect({
    revokedWhileShared,
    read,
    revoked: ctx.requests.flatMap((request) => (request.to === '/revoke' ? [request.token] : [])),
  }).toStrictEqual({
    revokedWhileShared: 0,
    read: 'beds for Bearer [secret removed]',

    // the read renewed the token before it was removed
    revoked: ['refresh-turnip-1'],
  });
});

test('it answers other-account for a consent again with another account, and keeps its token out', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern');
  const begun = await ctx.connect({ replaces: ref });

  ctx.provider.token = () => Promise.resolve(buildAccountAnswer('moss'));

  const answer = await ctx.finish({ state: begun.state });
  const listed = await ctx.list();

  expect({
    answer,
    kept: listed.kept.map((kept) => [kept.ref, kept.label]),
    revoked: ctx.requests[1]?.token,
  }).toStrictEqual({
    answer: { kind: 'refused', reason: 'other-account' },
    kept: [[ref, 'fern@garden.test']],
    revoked: 'refresh-of-moss',
  });
});

test.each([
  {
    title: 'keeps activity and drops the old token for the same verified account',
    before: true,
    after: true,
    why: 'dropped',
  },
  {
    title: 'keeps activity and forgets the old token without a new identity',
    before: true,
    after: false,
    why: 'forget',
  },
  {
    title: 'keeps activity and forgets the old token without a previous identity',
    before: false,
    after: true,
    why: 'forget',
  },
  {
    title: 'keeps activity and forgets the old token when neither sign-in identifies the account',
    before: false,
    after: false,
    why: 'forget',
  },
])('it $title', async (row) => {
  const ctx = await setupTest();
  const first = await ctx.connect();

  const initial = row.before
    ? buildAccountAnswer('fern', 'refresh-fern-1')
    : Response.json({ access_token: 'access-of-fern', refresh_token: 'refresh-fern-1' });

  ctx.provider.token = () => Promise.resolve(initial);

  await ctx.finish({ state: first.state });

  const signedIn = z.object({ ref: z.string() }).parse(ctx.heard[0]);
  const history = ctx.now.host.capability();

  const listed = await history.actByName('garden.list', {}, {});

  invariant(listed.kind === 'done');

  const activity = await history.act('kernel.activity', {});

  invariant(activity.kind === 'done');

  const begun = await ctx.connect({ replaces: signedIn.ref });

  const answer = row.after
    ? buildAccountAnswer('fern', 'refresh-fern-2')
    : Response.json({ access_token: 'access-of-fern', refresh_token: 'refresh-fern-2' });

  ctx.provider.token = () => Promise.resolve(answer);

  const result = await ctx.finish({ state: begun.state });
  const action = await ctx.now.host.readActionPayloads(activity.actionID);
  const list = await ctx.now.host.readActionPayloads(listed.actionID);
  const tokens = await ctx.now.host.readKindPayloads('secrets.secret-stored');

  expect({
    result,
    activity: action.settled?.kind,
    list: list.settled?.kind,
    versions: tokens,
  }).toStrictEqual({
    result: { kind: 'finished', to: '/plots' },
    activity: 'present',
    list: 'present',
    versions: [
      { kind: 'erased', erasedAtMs: expect.any(Number), why: row.why },
      { kind: 'present', payload: expect.objectContaining({ value: 'refresh-fern-2' }) },
    ],
  });

  const current = await history.act('kernel.activity', {});

  invariant(current.kind === 'done');

  expect(activity.value.records).toContainEqual(
    expect.objectContaining({ operation: 'garden.list' }),
  );

  expect(JSON.stringify([activity.value, current.value, list])).not.toMatch(
    /refresh-fern|access-of-fern/u,
  );
});

test.each([
  {
    title: 'leaves a damaged old token in the log for the same verified account',
    answer: () => buildAccountAnswer('fern', 'refresh-fern-2'),
    expected: { kind: 'damaged', detail: expect.any(String) },
  },
  {
    title: 'erases a damaged old token when the new sign-in names no account',
    answer: () => Response.json({ access_token: 'access-2', refresh_token: 'refresh-fern-2' }),
    expected: { kind: 'erased', erasedAtMs: expect.any(Number), why: 'forget' },
  },
])('it $title', async (row) => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern', 'refresh-fern-1');

  await ctx.damageToken();

  const begun = await ctx.connect({ replaces: ref });

  ctx.provider.token = () => Promise.resolve(row.answer());

  const result = await ctx.finish({ state: begun.state });
  const tokens = await ctx.now.host.readKindPayloads('secrets.secret-stored');

  expect({ result, tokens }).toStrictEqual({
    result: { kind: 'finished', to: '/plots' },
    tokens: [row.expected, { kind: 'present', payload: { value: 'refresh-fern-2', label: null } }],
  });
});

test('it leaves the old token in the log when it is damaged while the provider renews it', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern', 'refresh-fern-1');

  // A restart leaves no live token, so the next read renews.
  await ctx.restartWith('restart');

  ctx.provider.token = async () => {
    await ctx.damageToken();

    return buildAccountAnswer('fern', 'refresh-fern-2');
  };

  const read = await ctx.read(ref);
  const tokens = await ctx.now.host.readKindPayloads('secrets.secret-stored');

  expect({ read, tokens }).toStrictEqual({
    read: 'beds for Bearer [secret removed]',
    tokens: [
      { kind: 'damaged', detail: expect.any(String) },
      { kind: 'present', payload: { value: 'refresh-fern-2', label: null } },
    ],
  });
});

test('it gives a sign-in made again to the same account its old ref', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern', 'refresh-fern-1');
  const begun = await ctx.connect({ replaces: ref });

  ctx.provider.token = () => Promise.resolve(buildAccountAnswer('fern', 'refresh-fern-2'));

  const answer = await ctx.finish({ state: begun.state });
  const listed = await ctx.list();

  expect({ answer, kept: listed.kept.map((kept) => kept.ref) }).toStrictEqual({
    answer: { kind: 'finished', to: '/plots' },
    kept: [ref],
  });
});

test('it ends a renewal under way when you sign in again', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern', 'refresh-fern-1');
  const begun = await ctx.connect({ replaces: ref });

  ctx.provider.token = () => new Promise(() => {});

  const reading = ctx.read(ref);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  ctx.provider.token = () => Promise.resolve(buildAccountAnswer('fern', 'refresh-fern-2'));

  await ctx.finish({ state: begun.state });

  const first = await reading;
  const again = await ctx.read(ref);

  expect({ first, again }).toStrictEqual({
    first: expect.stringContaining('refused: '),
    again: expect.stringContaining('beds for Bearer '),
  });
});

test('it still renews by the action that signed in again, whose record stays', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern', 'refresh-fern-1');
  const begun = await ctx.connect({ replaces: ref });

  ctx.provider.token = () => Promise.resolve(buildAccountAnswer('fern', 'refresh-fern-2'));

  await ctx.finish({ state: begun.state });

  const action = await ctx.now.host.readActionPayloads(begun.actionID);

  expect(action).toMatchObject({ started: { kind: 'present' }, settled: { kind: 'present' } });
});

test('it gives a sign-in back no place that was taken from it since you asked', async () => {
  const ctx = await setupTest();
  const wide = await ctx.connect({ methods: ['GET', 'POST'] });

  ctx.provider.token = () => Promise.resolve(buildAccountAnswer('fern'));

  await ctx.finish({ state: wide.state });

  const before = await ctx.list();

  const replaces = before.kept[0]?.ref;

  const older = await ctx.connect({ replaces, methods: ['GET', 'POST'] });
  const narrower = await ctx.connect({ replaces, methods: ['GET'] }, 'phone');

  await ctx.finish({ state: narrower.state, sessionID: 'phone' });

  const answer = await ctx.finish({ state: older.state });
  const listed = await ctx.list();

  expect({
    answer,
    methods: listed.kept.flatMap((kept) =>
      listBindings(kept.sites ?? []).map((binding) => binding.methods),
    ),
  }).toStrictEqual({
    answer: { kind: 'refused', reason: 'not-kept' },
    methods: [['GET']],
  });
});

test('it refuses at its return a sign-in that renews one removed meanwhile, and sends no code', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern');
  const begun = await ctx.connect({ replaces: ref });

  await ctx.remove(ref);

  const answer = await ctx.finish({ state: begun.state });

  expect({ answer, sent: ctx.requests }).toStrictEqual({
    answer: { kind: 'refused', reason: 'removal-under-way' },
    sent: [],
  });
});

test('it waits for a removal of the same account to be told, then refuses the sign-in', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern');

  const answered = Promise.withResolvers<Response>();

  ctx.provider.revoke = () => answered.promise;

  await ctx.remove(ref);

  const removing = ctx.now.host.runWorker('secrets.remove-secrets');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const begun = await ctx.connect();

  ctx.provider.token = () => Promise.resolve(buildAccountAnswer('fern', 'refresh-fern-2'));

  const settled: string[] = [];

  const finishAndNote = async () => {
    const answer = await ctx.finish({ state: begun.state });

    settled.push('finished');

    return answer;
  };

  const finishing = finishAndNote();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  await ctx.list();

  const settledBefore = [...settled];

  answered.resolve(new Response(''));

  await removing;

  const answer = await finishing;

  expect({ settledBefore, answer }).toStrictEqual({
    settledBefore: [],
    answer: { kind: 'refused', reason: 'removal-under-way' },
  });
});

test('it refuses to finish a sign-in once you forget the action that asked for it, and sends no code', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  await ctx.now.host
    .capability()
    .actByName('kernel.forget', { subject: { type: 'kernel.action', id: begun.actionID } }, {});

  const answer = await ctx.finish({ state: begun.state });

  expect({ answer, sent: ctx.requests }).toStrictEqual({
    answer: { kind: 'refused', reason: 'not-found' },
    sent: [],
  });
});

test.each([
  { title: 'says no', status: 400, reason: 'provider-refused' },
  { title: 'is broken', status: 503, reason: 'provider-unreachable' },
])('it ends the sign-in when the provider $title', async (row) => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = () =>
    Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: row.status }));

  const answer = await ctx.finish({ state: begun.state });

  expect({ answer, heard: ctx.heard }).toStrictEqual({
    answer: { kind: 'refused', reason: row.reason },
    heard: [{ signIn: begun.signIn, reason: row.reason }],
  });
});

test('it ends the sign-in when a rule denies the token site, and sends no code', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.denied.add('secrets.sign-in');

  const answer = await ctx.finish({ state: begun.state });

  expect({ answer, sent: ctx.requests }).toStrictEqual({
    answer: { kind: 'refused', reason: 'provider-unreachable' },
    sent: [],
  });
});

test('it takes the same return again when no connection to the provider opened', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  const works = ctx.provider.token;

  ctx.provider.token = () =>
    Promise.reject(
      new SendRefusedError('no connection opened', { changed: 'nothing', canClear: true }),
    );

  const unsent = await ctx.finish({ state: begun.state });

  ctx.provider.token = works;

  const finished = await ctx.finish({ state: begun.state });

  expect({ unsent, finished }).toStrictEqual({
    unsent: { kind: 'refused', reason: 'try-again' },
    finished: { kind: 'finished', to: '/plots' },
  });
});

test("it renews and revokes a tool server's sign-in with its resource, at its private address", async () => {
  const ctx = await setupTest();

  const begun = await ctx.connect({
    site: 'https://accounts.test',
    resource: 'https://accounts.test/tools',
    within: '192.168.1.0/24',
  });

  await ctx.finish({ state: begun.state });

  const listed = await ctx.list();

  const ref = listed.kept[0]?.ref ?? '';

  ctx.now.host.clock.advance(8 * 24 * 60 * 60_000);

  await ctx.now.host.runWorker('secrets.renew-sign-ins');
  await ctx.remove(ref);
  await ctx.now.host.runWorker('secrets.remove-secrets');

  const place = [{ origin: 'https://accounts.test', within: '192.168.1.0/24' }];

  expect({
    sent: ctx.requests.map((request) => [request.to, request.resource]),
    judged: ctx.judged,
  }).toStrictEqual({
    sent: [
      ['/token', 'https://accounts.test/tools'],
      ['/token', 'https://accounts.test/tools'],
      ['/revoke', 'https://accounts.test/tools'],
    ],
    judged: [
      ['secrets.sign-in', place],
      ['secrets.renew', place],
      ['secrets.revoke', place],
    ],
  });
});

test('it gives up on a provider that stays silent for 30 seconds', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = () => new Promise(() => {});

  const finishing = ctx.finish({ state: begun.state });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  ctx.now.host.clock.advance(30_000);

  const answer = await finishing;

  expect(answer).toStrictEqual({ kind: 'refused', reason: 'provider-unreachable' });
});

test('it marks the credential failing after 3 failed refreshes in a row', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern');

  ctx.provider.token = () => Promise.resolve(new Response('', { status: 503 }));

  await ctx.read(ref);
  await ctx.read(ref);

  const heardAtOnce = ctx.heard.length;

  ctx.now.host.clock.advance(30_000);

  await ctx.read(ref);

  const heardOfTwo = ctx.heard.length;

  ctx.now.host.clock.advance(30_000);

  await ctx.read(ref);

  ctx.now.host.clock.advance(30_000);

  await ctx.read(ref);

  expect({ heardAtOnce, heardOfTwo, heard: ctx.heard }).toStrictEqual({
    heardAtOnce: 0,
    heardOfTwo: 0,
    heard: [{ ref, now: 'failing', reason: 'busy' }],
  });
});

test('it returns a failing credential to active when a refresh succeeds', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern');

  const works = ctx.provider.token;

  ctx.provider.token = () => Promise.resolve(new Response('', { status: 503 }));

  await ctx.read(ref);

  ctx.now.host.clock.advance(30_000);

  await ctx.read(ref);

  ctx.now.host.clock.advance(30_000);

  await ctx.read(ref);

  ctx.now.host.clock.advance(5 * 60_000);

  await ctx.restartWith('restart');

  ctx.provider.token = works;

  // Nobody reads the account. nixie tries a failing sign-in by itself.
  await ctx.now.host.runWorker('secrets.renew-sign-ins');

  expect(ctx.heard).toStrictEqual([
    { ref, now: 'failing', reason: 'busy' },
    { ref, now: 'working', reason: null },
  ]);
});

test('it tells the feature of a sign-in that the provider ended', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern');

  ctx.provider.token = () =>
    Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 }));

  await ctx.read(ref);

  const listed = await ctx.list();

  expect({ heard: ctx.heard, isEnded: listed.kept[0]?.isEnded }).toStrictEqual({
    heard: [{ ref, now: 'ended', reason: null }],
    isEnded: true,
  });
});

test("it reads the client's secret at each renewal, and removing it ends no sign-in", async () => {
  const ctx = await setupTest();
  const client = await ctx.putClient();
  const begun = await ctx.connect({ client });

  await ctx.finish({ state: begun.state });

  const kept = await ctx.list();

  const ref = kept.kept[0]?.ref ?? '';

  await ctx.now.host.host.writePorts((wired) =>
    ctx.parts().clients.put({ wired }, { ref: client, value: 'client-secret-quince' }),
  );

  ctx.now.host.clock.advance(2 * 60 * 60_000);

  await ctx.read(ref);
  await ctx.now.host.host.writePorts((wired) => ctx.parts().clients.remove({ wired }, client));

  ctx.now.host.clock.advance(2 * 60 * 60_000);

  const read = await ctx.read(ref);
  const listed = await ctx.list();

  expect({
    secrets: ctx.requests.map((request) => request.client_secret),
    read,
    isEnded: listed.kept[0]?.isEnded,
  }).toStrictEqual({
    secrets: ['client-secret-marrow', 'client-secret-quince'],
    read: 'refused: nixie holds no client secret for this account',
    isEnded: false,
  });
});

test("it sends no renewal once the client's secret may go to another site alone", async () => {
  const ctx = await setupTest();
  const client = await ctx.putClient();
  const begun = await ctx.connect({ client });

  await ctx.finish({ state: begun.state });

  const kept = await ctx.list();

  const elsewhere: Binding = {
    origins: ['https://accounts.elsewhere.test'],
    methods: ['POST'],
    placement: { kind: 'client' },
  };

  await ctx.now.host.host.writePorts((wired) =>
    ctx
      .parts()
      .clients.put(
        { wired, action: { id: begun.actionID, widensAccess: true } },
        { ref: client, value: 'client-secret-quince', sites: elsewhere },
      ),
  );

  ctx.now.host.clock.advance(2 * 60 * 60_000);

  const read = await ctx.read(kept.kept[0]?.ref ?? '');

  expect({ read, secrets: ctx.requests.map((request) => request.client_secret) }).toStrictEqual({
    read: 'refused: nixie holds no client secret for this account',
    secrets: ['client-secret-marrow'],
  });
});

test('it revokes the token that a renewal brings after its sign-in was removed', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern', 'refresh-fern-1');

  const renewed = Promise.withResolvers<Response>();

  ctx.provider.token = () => renewed.promise;

  const reading = ctx.read(ref);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.remove(ref);

  renewed.resolve(
    Response.json({ access_token: 'access-fern-2', refresh_token: 'refresh-fern-2' }),
  );

  await reading;

  await waitFor(() => {
    expect(ctx.requests.slice(1)).toStrictEqual([
      { to: '/revoke', token: 'refresh-fern-2', client_id: 'nixie-garden' },
    ]);
  });
});

test('it leaves another sign-in to the account working when a renewal ends after a removal', async () => {
  const ctx = await setupTest();
  const ref = await ctx.signInAs('fern', 'refresh-fern-1');

  await ctx.signInAs('fern', 'refresh-fern-2');

  const renewed = Promise.withResolvers<Response>();

  ctx.provider.token = () => renewed.promise;

  const reading = ctx.read(ref);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.remove(ref);

  renewed.resolve(
    Response.json({ access_token: 'access-fern-3', refresh_token: 'refresh-fern-3' }),
  );

  await reading;

  await ctx.now.host.runWorker('secrets.remove-secrets');

  expect(ctx.requests.map((request) => request.to)).toStrictEqual(['/token']);
});

test.each([
  { title: 'a page of another site', input: { returnTo: 'https://elsewhere.test/' } },
  { title: 'a page of another site in short', input: { returnTo: '//elsewhere.test/' } },
  {
    title: 'a page of another site in backslashes',
    input: { returnTo: String.raw`/\elsewhere.test/` },
  },
  {
    title: 'a page of another site after a step back',
    input: { returnTo: '/plots/..//elsewhere.test/' },
  },
  { title: 'a parameter that nixie sets', input: { params: { response_mode: 'form_post' } } },
  {
    title: "a parameter that nixie sets, in the page's own address",
    input: { page: 'https://accounts.test/auth?hl=en&Response_Mode=form_post' },
  },
  { title: "a secret that is no client's", input: { client: 'other/client/1' } },
])('it begins no sign-in with $title', async (row) => {
  const ctx = await setupTest();

  const asked = await ctx.now.host
    .capability(undefined, { cause: [{ type: 'garden.session', id: 'laptop' }] })
    .actByName('garden.connect', row.input, {});

  expect(asked.kind).toBe('failed');
});

test('it opens the page as a browser reads its path, which is the path that was checked', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect({ returnTo: '/beds/../plots?bed=north#top' });

  ctx.provider.token = () => Promise.resolve(buildAccountAnswer('fern'));

  const answer = await ctx.finish({ state: begun.state });

  expect(answer).toStrictEqual({ kind: 'finished', to: '/plots?bed=north#top' });
});

test('it begins no sign-in for work that no browser of yours asked for', async () => {
  const ctx = await setupTest();
  const asked = await ctx.now.host.capability().actByName('garden.connect', {}, {});

  expect(asked.kind).toBe('failed');
});

test('it keeps the code, the verifier and the tokens out of the log, the actions and the errors', async () => {
  const ctx = await setupTest();
  const begun = await ctx.connect();

  ctx.provider.token = (form) =>
    Promise.reject(new Error(`reset after ${form.code} and ${form.code_verifier}`));

  const answer = await ctx.finish({ state: begun.state });

  const verifier = ctx.requests[0]?.code_verifier ?? '';

  const second = await ctx.connect();

  ctx.provider.token = () => Promise.resolve(buildAccountAnswer('fern'));

  await ctx.finish({ state: second.state, code: 'code-of-the-return-2' });

  const kinds = ['secrets.sign-in-asked', 'secrets.sign-in-sent', 'secrets.sign-in-ended'];

  const payloads = await Promise.all(kinds.map((kind) => ctx.now.host.readKindPayloads(kind)));
  const action = await ctx.now.host.readActionPayloads(second.actionID);

  const told = JSON.stringify([answer, payloads, action, ctx.logged, ctx.heard]);

  const found = [
    verifier,
    begun.state,
    second.state,
    'code-of-the-return-1',
    'code-of-the-return-2',
    'access-of-fern',
    'refresh-of-fern',
  ].filter((value) => told.includes(value));

  expect({ isVerifierKnown: verifier.length > 20, found }).toStrictEqual({
    isVerifierKnown: true,
    found: [],
  });
});

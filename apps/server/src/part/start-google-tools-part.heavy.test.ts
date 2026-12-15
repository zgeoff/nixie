import { expect, test } from 'bun:test';
import { runActionAttempt } from '@heynixie/actions';
import {
  claimTestAction,
  createTestStep,
  queueTestAction,
  startTestActions,
} from '@heynixie/actions/test-utils';
import {
  buildTestClient,
  createDeviceSession,
  seedPasskey,
  startTestAPI,
} from '@heynixie/api/test-utils';
import type { ActionConnector } from '@heynixie/connections/connector';
import { startGoogleConnections } from '@heynixie/connections/test-utils';
import { startGmailTools } from '@heynixie/google/test-utils';
import { readRecords } from '@heynixie/log/records';
import { handleGoogleReturn } from '@heynixie/web/google-return';
import invariant from 'tiny-invariant';

function setupTest() {
  return {
    startConsentAPI: async () => {
      const api = await startTestAPI(undefined, { features: ['google'] });

      const google = await startGoogleConnections({
        sharedLog: { log: api.context.log, dataDir: api.dataDir },
      });

      api.setConnections(google.connections);

      const laptop = await createDeviceSession(api.context, 'laptop');
      const phone = await createDeviceSession(api.context, 'phone');

      // the laptop's last tap, which the sign-in of a new connection needs within the window
      const passkey = await seedPasskey(api.context, { caller: laptop.caller });

      api.context.passkeys.windows.set(laptop.caller.identityID, {
        passkeyID: passkey.passkeyID,
        closesAtMs: api.context.clock.now() + 60_000,
      });

      const returnTo = (token: string, query: string) =>
        handleGoogleReturn(
          api.url,
          (input, init) => fetch(input, init),
          new Request(`https://nixie.example.org/connections/google/return${query}`, {
            headers: { cookie: `nixie_session=${token}` },
          }),
        );

      const startConsent = async (token: string) => {
        const client = buildTestClient(api.url, token, 'https://nixie.example.org');

        const started = await client.connections.startConsent({
          clientActionID: crypto.randomUUID(),
          connector: 'google',
          connection: null,
        });

        return new URL(started.consentURL).searchParams.get('state') ?? '';
      };

      return {
        ...google,
        api,
        laptop,
        phone,
        returnTo,
        startConsent,
        listConnections: () =>
          buildTestClient(api.url, laptop.token, 'https://nixie.example.org').connections.list(),
      };
    },

    startGmailActions: async () => {
      const actions = await startTestActions();
      const step = await createTestStep(actions.context);

      return {
        ...actions,
        step,
        readOutcomes: async () => {
          const entries = await readRecords(actions.context.log, { afterSequence: 0, limit: 200 });

          return entries
            .map((entry) => entry.record)
            .filter((record) => record.kind === 'action.outcome')
            .map((record) => record.payload);
        },
        queueGmailSend: () =>
          queueTestAction(actions.context, {
            step,
            tool: 'gmail.send',
            actionHash: 'sha256:gmail-send-1',
            arguments: {
              connection: 'k3x9m2p7qa',
              to: ['sam@example.org'],
              cc: [],
              bcc: [],
              subject: 'Q3 numbers',
              text: 'Hi Sam.',
            },
            decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
          }),
        runGmailNext: async (connector: ActionConnector) => {
          const lease = await claimTestAction(actions.context, {
            holder: 'runner-a',
            leaseMs: 60_000,
          });

          await runActionAttempt(actions.context, lease, {
            connectors: new Map([['gmail.send', connector]]),
            leaseMs: 60_000,
          });
        },
      };
    },
  };
}

test('it completes a consent against a fake Google, and takes the account from the ID token', async () => {
  const base = setupTest();

  const ctx = await base.startConsentAPI();
  const state = await ctx.startConsent(ctx.laptop.token);

  const response = await ctx.returnTo(
    ctx.laptop.token,
    `?state=${state}&code=code-work&scope=ignored`,
  );

  const listed = await ctx.listConnections();

  expect([
    response.status,
    response.headers.get('location'),
    response.headers.get('cache-control'),
    response.headers.get('referrer-policy'),
    listed.map((connection) => [connection.account, connection.status, connection.missing]),
  ]).toStrictEqual([
    303,
    `/settings/connections/${listed[0]?.connection}`,
    'no-store',
    'no-referrer',
    [['work@example.test', 'active', []]],
  ]);
});

test('it sends the code, the client secret and a 43 character verifier to Google', async () => {
  const base = setupTest();

  const ctx = await base.startConsentAPI();
  const state = await ctx.startConsent(ctx.laptop.token);

  await ctx.returnTo(ctx.laptop.token, `?state=${state}&code=code-work`);

  const [request] = ctx.google.codeRequests;

  expect([
    request?.['grant_type'],
    request?.['client_secret'],
    request?.['code_verifier']?.length,
  ]).toStrictEqual(['authorization_code', 'fake-client-secret-value', 43]);
});

test('it works once: a second return with the same state keeps no second connection', async () => {
  const base = setupTest();

  const ctx = await base.startConsentAPI();
  const state = await ctx.startConsent(ctx.laptop.token);

  await ctx.returnTo(ctx.laptop.token, `?state=${state}&code=code-work`);

  const again = await ctx.returnTo(ctx.laptop.token, `?state=${state}&code=code-work`);
  const page = await again.text();
  const listed = await ctx.listConnections();

  expect([again.status, page.includes('CONSENT_NOT_FOUND'), listed.length]).toStrictEqual([
    400,
    true,
    1,
  ]);
});

test('it binds the state to the session that started it, and keeps it for that session', async () => {
  const base = setupTest();

  const ctx = await base.startConsentAPI();
  const state = await ctx.startConsent(ctx.laptop.token);
  const stolen = await ctx.returnTo(ctx.phone.token, `?state=${state}&code=code-work`);
  const stolenPage = await stolen.text();
  const own = await ctx.returnTo(ctx.laptop.token, `?state=${state}&code=code-work`);

  expect([stolen.status, stolenPage.includes('CONSENT_NOT_FOUND'), own.status]).toStrictEqual([
    400,
    true,
    303,
  ]);
});

test('it keeps nothing when the token response has no refresh token', async () => {
  const base = setupTest();

  const ctx = await base.startConsentAPI();

  ctx.google.accounts.set('code-grant-before', {
    sub: 'sub-before',
    email: 'before@example.test',
    scopes: ['gmail.modify'],
    hasRefreshToken: false,
  });

  const state = await ctx.startConsent(ctx.laptop.token);
  const response = await ctx.returnTo(ctx.laptop.token, `?state=${state}&code=code-grant-before`);
  const page = await response.text();
  const listed = await ctx.listConnections();

  expect([response.status, page.includes('NO_REFRESH_TOKEN'), listed]).toStrictEqual([
    400,
    true,
    [],
  ]);
});

test('it shows the error code of Google when Google refuses the code', async () => {
  const base = setupTest();

  const ctx = await base.startConsentAPI();
  const state = await ctx.startConsent(ctx.laptop.token);
  const response = await ctx.returnTo(ctx.laptop.token, `?state=${state}&code=code-unknown`);
  const page = await response.text();

  expect([
    response.status,
    page.includes('TOKEN_EXCHANGE_FAILED'),
    page.includes('invalid_grant'),
  ]).toStrictEqual([400, true, true]);
});

test('it answers a refused consent with its error code and keeps nothing', async () => {
  const base = setupTest();

  const ctx = await base.startConsentAPI();
  const state = await ctx.startConsent(ctx.laptop.token);
  const response = await ctx.returnTo(ctx.laptop.token, `?state=${state}&error=access_denied`);
  const page = await response.text();
  const listed = await ctx.listConnections();

  expect([response.status, page.includes('CONSENT_REFUSED'), listed]).toStrictEqual([
    400,
    true,
    [],
  ]);
});

test('it settles an unknown Gmail send as done once the Sent folder holds it, with one mail sent', async () => {
  const base = setupTest();

  const ctx = await base.startGmailActions();
  const gmail = await startGmailTools();

  const connector = gmail.findAction('gmail.send').queued;

  invariant(connector, 'gmail.send runs queued');

  await ctx.queueGmailSend();

  gmail.site.gmail.sendOutcomes.push('error_after_send');

  await ctx.runGmailNext(connector);

  ctx.clock.advance(300_000);

  await ctx.runGmailNext(connector);

  const outcomes = await ctx.readOutcomes();

  expect([
    outcomes.map((outcome) => outcome['status']),
    gmail.site.gmail.sent.length,
  ]).toStrictEqual([['done'], 1]);
});

test('it brings an unknown Gmail send to the owner when the Sent folder lacks it, and sends nothing again', async () => {
  const base = setupTest();

  const ctx = await base.startGmailActions();
  const gmail = await startGmailTools();

  const connector = gmail.findAction('gmail.send').queued;

  invariant(connector, 'gmail.send runs queued');

  await ctx.queueGmailSend();

  gmail.site.gmail.sendOutcomes.push('error_after_send');

  await ctx.runGmailNext(connector);

  gmail.site.gmail.messages.clear();
  gmail.site.gmail.sent.splice(0);
  ctx.clock.advance(300_000);

  await ctx.runGmailNext(connector);

  const outcomes = await ctx.readOutcomes();

  expect([
    outcomes.map((outcome) => outcome['status']),
    gmail.site.gmail.sent.length,
  ]).toStrictEqual([['unknown'], 0]);
});

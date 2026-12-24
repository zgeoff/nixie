import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SESSION_SUBJECT_TYPE, createDevices } from '@heynixie/devices';
import { buildSignInReturnURL, createHTTPTransport, createLiveFeeds } from '@heynixie/http-surface';
import type { Caller, FrameAnswer, OpenCapability } from '@heynixie/http-surface';
import type { UntypedCapability } from '@heynixie/kernel';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import { secrets, withSecrets } from '@heynixie/secrets';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { buildSmall } from '../build-small.ts';
import { ROLES } from '../constants.ts';
import { decide } from '../decide.ts';
import { installSmall } from '../install-small.ts';
import { startOnStore } from '../start-small.ts';
import { listSmallSurfaces } from '../surfaces/list-small-surfaces.ts';
import { createAccountsStandIn } from './create-accounts-stand-in.ts';
import { createGardenFeature } from './create-garden-feature.ts';

type SessionKindName = 'app' | 'screen';

const GARDEN_ROWS = ['garden.watch', 'garden.open-page', 'garden.connect'] as const;

// The small distribution with the garden feature and a second kind of session, a screen that stays
// signed in while it is connected, served on a free port. page is what the garden shows in a frame,
// given nixie's address, and the web client is one empty page. Disposing of it stops the server and the host and removes the folder.
export async function startGardenSmall(page: (origin: string) => FrameAnswer) {
  const stack = new AsyncDisposableStack();

  const folder = mkdtempSync(join(tmpdir(), 'small-garden-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  try {
    const rootKeyPath = join(folder, 'root.key');
    const webDir = join(folder, 'web');

    writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
    mkdirSync(webDir);
    writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>garden</title>');

    const lines: string[] = [];
    const accounts = createAccountsStandIn();

    const parts = {
      files: { dataPath: join(folder, 'small.db'), rootKeyPath },
      clock: manualClock(Date.UTC(2031, 2, 3, 9)),
      ids: createTestIDs(),
      homeZone: 'UTC',
      origin: null,
      model: null,
      network: null,
      backupDir: null,
      log: (...line: Parameters<typeof throwHookFailure>) => {
        lines.push(JSON.stringify(line));

        throwHookFailure(...line);
      },
    };

    const installed = await installSmall(parts);

    invariant(installed.kind === 'installed', `the install ended ${JSON.stringify(installed)}`);

    const started = await startOnStore(
      parts,
      { ...ROLES, screen: 'the garden screen' },
      (actors, options) => {
        const small = buildSmall(actors, options, listSmallSurfaces);

        const signedIn = createDevices({
          sessionKinds: [
            { name: 'app', actor: actors.owner, hasFeed: true },
            { name: 'screen', actor: actors.screen, staysWhileOpen: true },
          ],
          origin: null,
          transport: 'http',
        });

        const secretsService = secrets.create({
          alsoKnown: options.mountedSecrets,
          browsers: {
            isSessionOpen: signedIn.isSessionOpen,
            sessionType: SESSION_SUBJECT_TYPE,
            returnURL: buildSignInReturnURL('https://small.garden.test'),
          },
        });

        const garden = createGardenFeature(signedIn);

        const runsFreely = new Set(Object.values(actors).map((actor) => actor.id));

        return {
          capabilities: small.capabilities,
          health: small.health,
          signedIn,
          secretsService,
          garden,
          plan: {
            ...small.plan,
            features: [...small.plan.features, garden.feature] as const,
            services: [
              signedIn,
              secretsService,
              small.timing,
              small.threading,
              small.running,
            ] as const,
            scrubText: secretsService.scrubText,
            scrubPayload: secretsService.scrubPayload,
            network: withSecrets(accounts.network, secretsService.unsealing),
            capabilities: {
              ...small.capabilities,
              rows: [...small.capabilities.rows, ...GARDEN_ROWS],
              callers: [...small.capabilities.callers, 'screen'],
            },
            policy: signedIn.guard((_wired, input) => Promise.resolve(decide(input, runsFreely))),
          },
        };
      },
    );

    invariant(started.kind === 'started', () => `the start ended ${JSON.stringify(started)}`);

    const host = started.host;
    const actors = started.actors;
    const built = started.built;

    stack.defer(async () => {
      await host.stop({ graceMs: 0 });
    });

    const signIn = host.capability(actors['sign-in'], built.capabilities.for('sign-in'));
    const hostCommands = host.capability(actors.host, built.capabilities.for('host'));

    const makeOwn = (sessionID: string, sessionKind: string) => {
      const options = {
        cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }],
        transport: 'http',
        inspection: true,
      } as const;

      return sessionKind === 'screen'
        ? host.capability(actors.screen, GARDEN_ROWS, options)
        : host.capability(
            actors.owner,
            [...built.capabilities.for('you'), ...GARDEN_ROWS],
            options,
          );
    };

    const pickCapability = (caller: Caller) =>
      match(caller)
        .returnType<ReturnType<OpenCapability> & Pick<UntypedCapability, 'listOffered'>>()
        .with({ kind: 'session' }, (session) => makeOwn(session.sessionID, session.sessionKind))
        .with({ kind: 'signed-out' }, () => signIn)
        .with({ kind: 'reader' }, () => {
          throw new Error('this distribution has no reader');
        })
        .exhaustive();

    const served = await serveStarting({
      listen: { hostname: '127.0.0.1', port: 0 },
      webDir,
      socketPath: readSocketPath(parts.files.dataPath),
      clock: parts.clock,
      log: parts.log,
    });

    invariant(served.kind === 'serving', `it did not serve: ${JSON.stringify(served)}`);

    const listening = served.listening;

    stack.defer(async () => {
      listening.endRequests();

      const stopping = listening.stop();

      // The stop gives a client that was cut off a moment on this clock, which only a test moves.
      parts.clock.advance(1000);

      await stopping;
    });

    listening.attach({
      web: createHTTPTransport({
        openCapability: pickCapability,
        listOffered: (caller) =>
          host.readPorts((wired) => pickCapability(caller).listOffered(wired)),
        live: createLiveFeeds({ clock: parts.clock, ids: parts.ids, log: parts.log }),
        signedIn: built.signedIn,
        readHeadSeq: () => host.readHeadSeq(),
        readCurrentPreviews: () => Promise.resolve([]),
        clock: parts.clock,
        sessionRecheckMs: 30_000,
        files: null,
        finishSignIn: built.secretsService.finishSignIn,
        connections: [built.garden.live],
        framePages: [
          {
            name: 'garden',
            answer: async (ticket, asked) => {
              const isOpen = await host.writePorts((wired) =>
                built.garden.takeTicket(wired, ticket),
              );

              return isOpen ? page(asked.origin) : null;
            },
          },
        ],
        origin: null,
        log: parts.log,
      }),
      health: built.health.status,
      commands: {
        readHealth: built.health.readReport,
        issueCode: () => Promise.reject(new Error('the garden runs no host command')),
      },
    });

    const issueCode = async (sessionKind: SessionKindName): Promise<string> => {
      const issued = await hostCommands.act('devices.issue-operator-code', { sessionKind });

      invariant(issued.kind === 'done', `the code ended ${JSON.stringify(issued)}`);

      return issued.value.code;
    };

    const origin = `http://127.0.0.1:${String(listening.port)}`;

    return {
      origin,
      clock: parts.clock,
      watching: built.garden.watching,
      signIns: built.garden.signIns,

      // What the garden service was asked, and each line of nixie's log.
      asked: accounts.requests,
      lines,

      // A code for one sign-in in the web client.
      issueCode,

      // Signs a device of the kind in, and gives what it may do.
      signIn: async (sessionKind: SessionKindName) => {
        const code = await issueCode(sessionKind);

        const enrolled = await signIn.act('devices.enrol', {
          clientActionID: code,
          code,
          deviceName: `the garden ${sessionKind}`,
        });

        invariant(
          enrolled.kind === 'done' && enrolled.value.kind === 'enrolled',
          `the sign-in ended ${JSON.stringify(enrolled)}`,
        );

        const sessionID = enrolled.value.sessionID;

        return {
          sessionID,
          token: enrolled.value.token,

          // Has the browser lock itself once nobody has touched it for a minute.
          lockAfterMinute: async (): Promise<void> => {
            const own = host.capability(actors.owner, ['devices.set-auto-lock'], {
              cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }],
              transport: 'http',
            });

            const locking = await own.act('devices.set-auto-lock', { afterMinutes: 1 });

            invariant(locking.kind === 'done', `the setting ended ${JSON.stringify(locking)}`);
          },

          // Begins a sign-in to the garden service, and gives the state of its return.
          connect: async (): Promise<string> => {
            const begun = await makeOwn(sessionID, sessionKind).act('garden.connect', {});

            invariant(begun.kind === 'done', `the sign-in ended ${JSON.stringify(begun)}`);

            return new URL(begun.value.authorizeURL).searchParams.get('state') ?? '';
          },
          openPage: async (): Promise<string> => {
            const opened = await makeOwn(sessionID, sessionKind).act('garden.open-page', {});

            invariant(opened.kind === 'done', `the page ended ${JSON.stringify(opened)}`);

            return opened.value.ticket;
          },
        };
      },

      // Signs a device out, as the user does from another one.
      revoke: async (sessionID: string): Promise<void> => {
        const you = host.capability(actors.owner, ['devices.revoke']);

        const revoked = await you.act('devices.revoke', { sessionID });

        invariant(revoked.kind === 'done', `the revoke ended ${JSON.stringify(revoked)}`);
      },
      dispose: () => stack.disposeAsync(),
    };
  } catch (error) {
    await stack.disposeAsync();

    throw error;
  }
}

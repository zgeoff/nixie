import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import { createLiveFeeds } from '@heynixie/http-surface';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { openStartingServer } from './open-starting-server.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-starting-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const clock = createFakeClock({ startMs: Date.UTC(2031, 2, 3) });
  const live = createLiveFeeds({ clock, ids: systemIDs, printFailure: () => {} });
  const opened = openStartingServer({ port: 0 }, { clock, print: () => {}, live });

  invariant(opened.kind === 'open', 'the server did not open');
  onTestFinished(() => opened.server.stop());

  const signIn = async (nixie: NixieHost, deviceName: string) => {
    const issued = await nixie.hostCommands.act('devices.issue-operator-code', {});

    invariant(issued.kind === 'done', `the code ended ${issued.kind}`);

    const enrolled = await nixie.sessions.enrol({
      clientActionID: `enrol ${deviceName}`,
      code: issued.value.code,
      deviceName,
    });

    invariant(enrolled.kind === 'enrolled', `the enrolment ended ${enrolled.kind}`);

    const client = buildNixieClient({
      baseURL: opened.server.url,
      fetch: (input, init) => fetch(input, init),
      headers: { [clientHeaderName]: 'test-page', authorization: `Bearer ${enrolled.token}` },
    });

    return { sessionID: enrolled.sessionID, client };
  };

  return {
    clock,
    attach: opened.attach,

    // Serves the host, and counts the session checks that the server has had an answer to.
    attachCounted: (nixie: NixieHost) => {
      const checks = { answered: 0 };

      opened.attach({
        ...nixie,
        sessions: {
          ...nixie.sessions,
          check: async (token, options) => {
            const checked = await nixie.sessions.check(token, options);

            checks.answered += 1;

            return checked;
          },
        },
      });

      return checks;
    },

    signIn,

    // Signs a browser in, and holds its live stream open as an idle page does.
    openIdlePage: async (nixie: NixieHost) => {
      const page = await signIn(nixie, 'kitchen tablet');

      const controller = new AbortController();

      const stream = await page.client.follow({ previews: true }, { signal: controller.signal });

      const seen: unknown[] = [];

      const reading = toSettledResult(
        (async () => {
          for await (const event of stream) {
            seen.push(event);
          }
        })(),
      );

      onTestFinished(async () => {
        controller.abort();

        await reading;
      });

      await waitFor(() => {
        expect(seen).toHaveLength(1);
      });
    },

    // Starts nixie on an installed store, as a start does once every service is ready.
    startHost: async () => {
      const installed = await writeInstalledStore(folder);

      const started = await startNixieHost(
        { ...installed, zone: 'UTC' },
        {
          clock,
          ids: systemIDs,
          onCommitHookError: (error) => {
            throw error;
          },
        },
      );

      invariant(started.kind === 'started', 'the host did not start');
      onTestFinished(() => started.nixie.stop({ graceMs: 0 }));

      return started.nixie;
    },
    read: async (path: string) => {
      const response = await fetch(`${opened.server.url}${path}`, { method: 'GET' });

      return { status: response.status, body: await response.text() };
    },
  };
}

test('it answers readiness and the API as unready, with 503, and liveness as ready, until the host joins', async () => {
  const ctx = setupTest();

  const answers = await Promise.all(
    ['/health/ready', '/rpc/kernel/activity', '/health/live'].map((path) => ctx.read(path)),
  );

  expect(answers).toStrictEqual([
    { status: 503, body: '{"status":"unready"}' },
    { status: 503, body: '{"status":"unready"}' },
    { status: 200, body: '{"status":"ready"}' },
  ]);
});

test('it answers readiness as ready once the host joins', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const health = await ctx.read('/health/ready');

  expect(health).toStrictEqual({ status: 200, body: '{"status":"ready"}' });
});

test('it adds nothing to the log while a page sits idle for 10 minutes of session checks', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startHost();

  const checks = ctx.attachCounted(nixie);

  await ctx.openIdlePage(nixie);

  const headSeq = await nixie.host.readHeadSeq();

  const first = checks.answered;

  for (const step of Array.from({ length: 20 }, (_, index) => index + 1)) {
    ctx.clock.advance(30_000);

    await waitFor(() => {
      // Wakes a stream that went to sleep only after the clock had moved past its next check.
      ctx.clock.advance(0);

      expect(checks.answered).toBe(first + step);
    });
  }

  const headSeqAfter = await nixie.host.readHeadSeq();

  expect(headSeqAfter).toBe(headSeq);
});

test("it answers each signed-in browser on its own session's capability", async () => {
  const ctx = setupTest();

  const nixie = await ctx.startHost();

  const actingAs: string[] = [];

  ctx.attach({
    ...nixie,
    youOn: (sessionID) => {
      actingAs.push(sessionID);

      return nixie.youOn(sessionID);
    },
  });

  const phone = await ctx.signIn(nixie, 'phone');
  const laptop = await ctx.signIn(nixie, 'laptop');

  await phone.client.list({});
  await laptop.client.list({});

  expect(actingAs).toStrictEqual([phone.sessionID, laptop.sessionID]);
});

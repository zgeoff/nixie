import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NixieClient } from '@heynixie/contract';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import { buildTool } from '@heynixie/mcp/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startStandInServer } from '../src/mcp/test-utils/start-stand-in-server.ts';
import { postTestMessage } from '../src/test-utils/post-test-message.ts';
import { readTestMessages } from '../src/test-utils/read-test-messages.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { readAnsweredTurn } from '../src/test-utils/recover/read-answered-turn.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';

async function setupTest(speaks: 'current' | 'older') {
  const folder = createTempDir('use-tool-server').path;
  const trustPath = join(folder, 'trust.pem');

  const server = await startStandInServer({
    speaks,
    tools: [
      buildTool({
        name: 'count_trees',
        inputSchema: { type: 'object', properties: { row: { type: 'integer' } } },
        annotations: { readOnlyHint: true },
      }),
    ],
  });

  await writeFile(trustPath, server.certificate);

  const model = await startTurnModel(
    folder,
    { name: 'orchard_count_trees', input: { row: 3 } },
    'Twelve of them.',
  );

  const nixie = await createFaultNixie(folder, {
    ...model.env,
    NODE_EXTRA_CA_CERTS: trustPath,
    NIXIE_TEST_TOOL_SERVER_ORIGIN: server.origin,
  });

  return {
    nixie,
    server,

    // Connects the server and signs in to it as a browser does, with a passkey that it adds and then
    // taps.
    connectServer: async (you: NixieClient, nixieURL: string) => {
      const origin = `http://localhost:${new URL(nixieURL).port}`;

      const authenticator = await createTestAuthenticator();

      const begun = await you.session.beginPasskey({
        by: { kind: 'sign-in-code' },
        endsOthers: false,
      });

      invariant(begun.kind === 'begun', 'the passkey was refused');

      const response = await authenticator.register(begun.options, { origin });

      await you.session.finishPasskey({
        clientActionID: 'add-passkey',
        response: z.json().parse(response),
        label: null,
      });

      const input = {
        server: 'orchard',
        url: `HTTPS://LOCALHOST:${new URL(server.url).port}/shed/%2e%2e/mcp`,
        signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] },
      };

      const asked = await you.session.askTap({
        purpose: { kind: 'act', operation: 'mcp.connect', input },
      });

      invariant(asked.kind === 'asked', 'no passkey can answer');

      const evidence = await authenticator.assert(asked.options, { origin });

      const connected = await you.act('mcp.connect', input, {
        clientActionID: 'connect-server',
        tap: { evidence: z.json().parse(evidence) },
      });

      invariant(connected.kind === 'done', JSON.stringify(connected));

      const found = await you.act(
        'mcp.find-sign-in',
        { server: 'orchard' },
        { clientActionID: 'find-sign-in' },
      );

      invariant(found.kind === 'done', JSON.stringify(found));

      // The tap still counts.
      const signIn = await you.act('mcp.sign-in', { server: 'orchard' });

      invariant(signIn.kind === 'done', JSON.stringify(signIn));

      const page = new URL(signIn.value.authorizeURL);

      const finished = await you.session.finishSignIn({
        state: page.searchParams.get('state') ?? '',
        code: 'code-1',
        error: null,
        issuer: server.origin,
      });

      invariant(finished.kind === 'finished', JSON.stringify(finished));
    },
  };
}

test.each(['current', 'older'] as const)(
  'it connects a server that speaks the %s form, signs in, uses it, lists its changed tools and disconnects it',
  async (speaks) => {
    const ctx = await setupTest(speaks);

    await using first = await ctx.nixie.start(null);

    const token = await ctx.nixie.enrol(first);

    const you = ctx.nixie.connect(first, token);

    await ctx.connectServer(you, first.url);

    await waitFor(async () => {
      const read = await you.act('mcp.list-servers', {});

      invariant(
        read.kind === 'done' && read.value.servers[0]?.tools?.length === 1,
        JSON.stringify(read),
      );
    });

    await postTestMessage(you, { message: 'How many trees are in row 3?' });

    const turn = await readAnsweredTurn(you);

    await first.stop();

    ctx.server.setTools([
      buildTool({ name: 'count_trees', description: 'Counts the living trees.' }),
      buildTool({ name: 'list_rows' }),
    ]);

    // nixie lists each server again as it starts.
    await using second = await ctx.nixie.start(null);

    const later = ctx.nixie.connect(second, token);

    const listed = await waitFor(async () => {
      const read = await later.act('mcp.list-servers', {});

      invariant(
        read.kind === 'done' && read.value.servers[0]?.tools?.length === 2,
        JSON.stringify(read),
      );

      return read;
    });

    const posted = await readTestMessages(later);

    await later.act('mcp.disconnect', { server: 'orchard' });

    const left = await later.act('mcp.list-servers', {});

    expect({ turn, listed, posted, left }).toMatchObject({
      turn: {
        texts: ['How many trees are in row 3?', 'Twelve of them.'],
        toolUses: ['done', 'done'],
      },
      listed: { value: { servers: [{ tools: [{ name: 'count_trees' }, { name: 'list_rows' }] }] } },
      posted: {
        value: [{ text: 'How many trees are in row 3?' }, { text: 'Twelve of them.' }],
      },
      left: { kind: 'done', value: { servers: [] } },
    });
  },
);

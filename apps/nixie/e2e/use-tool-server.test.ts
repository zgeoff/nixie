import { expect, test } from 'bun:test';
import type { NixieClient } from '@heynixie/contract';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import { buildTool, startStandInServer } from '@heynixie/mcp/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { readAnsweredTurn } from '../src/test-utils/recover/read-answered-turn.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';

async function setupTest(speaks: 'current' | 'older') {
  const folder = createTempDir('use-tool-server').path;

  const server = startStandInServer({
    key: 'pear-pear-pear-pear',
    speaks,
    tools: [
      buildTool({
        name: 'count_trees',
        inputSchema: { type: 'object', properties: { row: { type: 'integer' } } },
        annotations: { readOnlyHint: true },
      }),
    ],
  });

  const model = await startTurnModel(
    folder,
    { name: 'orchard_count_trees', input: { row: 3 } },
    'Twelve of them.',
  );

  const nixie = await createFaultNixie(folder, {
    ...model.env,
    NIXIE_LOCAL_ORIGINS: `${String(model.env['NIXIE_LOCAL_ORIGINS'])} ${server.origin}`,
  });

  return {
    nixie,
    server,

    // Connects the server as a browser does, with a passkey that it adds and then taps.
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

      const input = { server: 'orchard', url: server.url, key: 'pear-pear-pear-pear' };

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
    },
  };
}

test.each(['current', 'older'] as const)(
  'it connects a server that speaks the %s form, uses it, says what it changed and disconnects it',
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

    await you.act('conversation.post', { text: 'How many trees are in row 3?' });

    const turn = await readAnsweredTurn(you);

    await first.stop();

    ctx.server.setTools([
      buildTool({ name: 'count_trees', description: 'Counts the living trees.' }),
      buildTool({ name: 'list_rows' }),
    ]);

    // nixie lists each server again as it starts.
    await using second = await ctx.nixie.start(null);

    const later = ctx.nixie.connect(second, token);

    const news = await waitFor(async () => {
      const read = await later.act('conversation.read', {});

      invariant(read.kind === 'done' && read.value.length === 3, JSON.stringify(read));

      return read.value.at(-1);
    });

    await later.act('mcp.disconnect', { server: 'orchard' });

    const left = await later.act('mcp.list-servers', {});

    expect({ turn, news, left }).toMatchObject({
      turn: {
        texts: ['How many trees are in row 3?', 'Twelve of them.'],
        toolUses: ['done', 'done'],
      },
      news: { state: 'present', text: expect.stringContaining('list_rows') },
      left: { kind: 'done', value: { servers: [] } },
    });
  },
);

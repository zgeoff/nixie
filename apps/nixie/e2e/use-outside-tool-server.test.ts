import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { waitFor } from '@zgeoff/testing';
import { startMCPHost } from '../src/mcp/test-utils/start-mcp-host.ts';
import { startSignInDoor } from '../src/mcp/test-utils/start-sign-in-door.ts';

// The variable holds the address on loopback of the MCP project's own server,
// @modelcontextprotocol/server-everything. It takes no sign-in, so the test puts one of its own in front.
test.skipIf(process.env['NIXIE_MCP_REAL_SERVER'] === undefined).each(['current', 'older'] as const)(
  'it lists a server that somebody else wrote in the %s form, uses it and disconnects it, with no restart',
  async (speaks) => {
    const target = process.env['NIXIE_MCP_REAL_SERVER'] ?? '';
    const seen: string[] = [];

    const door = await startSignInDoor(async (request, token) => {
      const headers = new Headers(request.headers);

      const isTokenRight = headers.get('authorization') === `Bearer ${token}`;

      // An older server knows nothing of the current form.
      const isKnown = speaks === 'current' || headers.get('mcp-method') === null;

      headers.delete('authorization');
      headers.delete('host');

      const body = await request.arrayBuffer();

      if (!isTokenRight || !isKnown) {
        return new Response('no', { status: isTokenRight ? 400 : 401 });
      }

      seen.push(new URL(request.url).pathname);

      return fetch(target, { method: request.method, headers, body });
    });

    const host = await startMCPHost('real', door);

    await waitFor(() => {
      expect(host.listTools()).toContain('real.echo');
    });

    await host.chooseSearchingModel();

    await host.runTurn([
      { name: 'tool_search', input: { query: 'real echo' } },
      { name: 'real_echo', input: { message: 'the pears are ripe' } },
    ]);

    const picture = await host.you.actByName('real.get-tiny-image', {});
    const disconnected = await host.you.actByName('mcp.disconnect', { server: 'real' });
    const path = await host.exportLog();

    const exported = readFileSync(path).toString('latin1');
    const hasPicture: unknown = expect.objectContaining({ pictures: [expect.any(String)] });
    const spoken = JSON.stringify(host.requests);
    const lines = host.lines.join('\n');

    expect({
      result: host.requests.at(-1)?.messages.at(-1),
      picture,
      disconnected,
      left: host.listTools(),
      paths: [...new Set(seen)],
      hasToken: [exported, lines, spoken].map((text) => text.includes('token-1-of-the-orchard')),
    }).toStrictEqual({
      result: expect.objectContaining({
        isError: false,
        text: expect.stringContaining('Echo: the pears are ripe'),
      }),
      picture: expect.objectContaining({
        kind: 'done',
        value: hasPicture,
      }),
      disconnected: {
        kind: 'done',
        actionID: expect.any(String),
        sources: expect.any(Array),
        changed: 'real',
        value: true,
      },
      left: [],
      paths: ['/mcp'],
      hasToken: [false, false, false],
    });
  },
);

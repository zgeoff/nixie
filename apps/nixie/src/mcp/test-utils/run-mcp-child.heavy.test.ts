import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-mcp-'));
  const requests: string[] = [];
  const arrived = Promise.withResolvers<undefined>();

  // The first request is held open, as by a server that never answers before nixie dies.
  const answerRequest = async (request: Request): Promise<Response> => {
    requests.push(new URL(request.url).pathname);
    arrived.resolve(undefined);

    if (requests.length === 1) {
      await new Promise<never>(() => {});
    }

    return new Response('wet');
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  const spawn = (mode: 'act' | 'resume', tool: string) => {
    const child = Bun.spawn(
      [
        'bun',
        join(import.meta.dir, 'run-mcp-child.ts'),
        mode,
        join(folder, 'nixie.db'),
        server.url.href,
        tool,
      ],
      { stdout: 'pipe', stderr: 'inherit' },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  onTestFinished(async () => {
    await server.stop(true);

    rmSync(folder, { recursive: true, force: true });
  });

  return {
    requests,

    // Starts nixie, asks for the tool, and kills the process once the request reaches the server.
    callThenKill: async (tool: string) => {
      const child = spawn('act', tool);

      await arrived.promise;

      child.kill('SIGKILL');

      await child.exited;

      return child.signalCode;
    },
    resume: async (tool: string) => {
      const printed = await new Response(spawn('resume', tool).stdout).text();

      const kept: unknown = JSON.parse(printed);

      return kept;
    },
  };
}

test.each([
  {
    title: 'asks whether a tool that changes things ran, and never calls it again',
    tool: 'dig',
    requests: ['/dig'],
    kept: {
      result: 'sent',
      question: ['garden.dig', 'Run dig on garden', ['retry', 'happened', 'drop']],
    },
  },
  {
    title: 'calls a tool that only reads again, and asks nobody',
    tool: 'soil',
    requests: ['/soil', '/soil'],
    kept: { result: 'done', question: null },
  },
])('it $title, when nixie is killed while the server has the request', async (row) => {
  const ctx = setupTest();

  const signal = await ctx.callThenKill(row.tool);
  const kept = await ctx.resume(row.tool);

  expect({ signal, kept, requests: ctx.requests }).toStrictEqual({
    signal: 'SIGKILL',
    kept: { ...row.kept, tools: ['garden.dig', 'garden.soil'] },
    requests: [...row.requests],
  });
});

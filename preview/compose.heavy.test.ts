import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';

async function setupTest() {
  const text = await Bun.file(join(import.meta.dir, 'compose.yaml')).text();

  const compose: unknown = Bun.YAML.parse(text);
  const services: unknown = Reflect.get(new Object(compose), 'services');
  const nixie: unknown = Reflect.get(new Object(services), 'nixie');
  const healthcheck: unknown = Reflect.get(new Object(nixie), 'healthcheck');
  const command: unknown = Reflect.get(new Object(healthcheck), 'test');

  // the script probes the server's fixed port, so the test points it at a stand-in's port
  const runHealthcheck = (port: number): Promise<number> => {
    const script = String(Reflect.get(new Object(command), 3));

    // the script also reads the report schema from the image's app folder, which is the repo here
    const local = script
      .replace('127.0.0.1:8080', `127.0.0.1:${port}`)
      .replace('/app/', `${join(import.meta.dir, '..')}/`);

    const child = Bun.spawn(['bun', '-e', local], {
      stdout: 'ignore',
      stderr: 'ignore',
    });

    return child.exited;
  };

  return { command, runHealthcheck };
}

test('it checks health with a bun command, not a command that starts nixie', async () => {
  const ctx = await setupTest();

  expect(ctx.command).toMatchObject(['CMD', 'bun', '-e', expect.stringContaining('/health/ready')]);
});

test.each([
  { name: 'ready', status: 200, body: '{"status":"ready","parts":{}}', code: 0 },
  { name: 'degraded', status: 200, body: '{"status":"degraded","parts":{}}', code: 1 },
  { name: 'unready', status: 503, body: '{"status":"unready","parts":{}}', code: 1 },
  { name: 'a report with no parts', status: 200, body: '{"status":"ready"}', code: 1 },
  { name: 'not JSON', status: 200, body: 'starting', code: 1 },
])('it exits $code when the server answers $name', async (row) => {
  const ctx = await setupTest();

  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => new Response(row.body, { status: row.status }),
  });

  onTestFinished(() => server.stop(true));

  const code = await ctx.runHealthcheck(server.port ?? 0);

  expect(code).toBe(row.code);
});

test('it exits 1 when nothing listens on the server port', async () => {
  const ctx = await setupTest();

  const listener = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() });
  const port = listener.port ?? 0;

  await listener.stop(true);

  const code = await ctx.runHealthcheck(port);

  expect(code).toBe(1);
});

test('it gives the enrolment service the same model route as nixie', async () => {
  const text = await Bun.file(join(import.meta.dir, 'compose.yaml')).text();

  const compose: unknown = Bun.YAML.parse(text);
  const services: unknown = Reflect.get(new Object(compose), 'services');

  const route = (name: string): unknown => {
    const service: unknown = Reflect.get(new Object(services), name);
    const environment: unknown = Reflect.get(new Object(service), 'environment');

    return Reflect.get(new Object(environment), 'NIXIE_PREVIEW_MODEL_ROUTE');
  };

  expect(route('enrol')).toBe(route('nixie'));
});

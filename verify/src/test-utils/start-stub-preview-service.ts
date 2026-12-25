import { onTestFinished } from 'bun:test';

export interface StubCall {
  readonly procedure: string;
  readonly token: string | null;
  readonly input: unknown;
}

export interface StubReply {
  readonly status?: number;
  readonly output: unknown;
}

// A stand-in for the preview service on a loopback port, which answers each procedure in the wire
// format of its API, so a test runs the service's real CLI against it. It records each call, and
// answers 404 to a procedure the test gives no reply for.
export function startStubPreviewService(replies: Readonly<Record<string, StubReply>>): {
  url: string;
  env: Record<string, string>;
  calls: StubCall[];
} {
  const calls: StubCall[] = [];

  const answerRequest = async (request: Request): Promise<Response> => {
    const procedure = new URL(request.url).pathname.replace('/rpc/previews/', '');

    const body = await request.json();

    calls.push({
      procedure,
      token: request.headers.get('authorization'),
      input: Reflect.get(new Object(body), 'json'),
    });

    const reply = replies[procedure];

    return Response.json(
      { json: reply?.output ?? null, meta: [] },
      { status: reply === undefined ? 404 : (reply.status ?? 200) },
    );
  };

  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: answerRequest });

  onTestFinished(() => server.stop(true));

  const url = `http://127.0.0.1:${String(server.port)}`;

  return { url, env: { STICKYBEAK_URL: url, STICKYBEAK_TOKEN: 'invented-token' }, calls };
}

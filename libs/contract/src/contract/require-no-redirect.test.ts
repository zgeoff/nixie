import { expect, test } from 'bun:test';
import { MalformedResponseError } from '@orpc/client';
import { requireNoRedirect } from './require-no-redirect';

test.each([200, 204, 400, 404, 503])('it passes an answer of status %d', async (status) => {
  await expect(requireNoRedirect(new Response(null, { status }))).toResolve();
});

test.each([301, 302, 303, 307, 308])(
  "it rejects a redirect of status %d as an answer that is not nixie's, with that status",
  async (status) => {
    const response = new Response(null, {
      status,
      headers: { location: 'http://other.example.test/rpc/nixie/read' },
    });

    const outcome = await requireNoRedirect(response).catch((error: unknown) => error);

    expect(outcome).toBeInstanceOf(MalformedResponseError);

    expect(outcome).toMatchObject({
      message: `nixie answered with ${String(status)}`,
      response: { status },
    });
  },
);

test('it rejects a redirect that a browser hides, which has status 0', async () => {
  const response = Object.defineProperties(new Response(null), {
    type: { value: 'opaqueredirect' },
    status: { value: 0 },
  });

  const outcome = await requireNoRedirect(response).catch((error: unknown) => error);

  expect(outcome).toBeInstanceOf(MalformedResponseError);

  expect(outcome).toMatchObject({
    message: 'nixie answered with a redirect',
    response: { status: 0 },
  });
});

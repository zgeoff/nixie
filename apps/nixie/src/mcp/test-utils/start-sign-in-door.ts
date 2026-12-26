import { createSignInSite } from '@heynixie/mcp/test-utils';
import { createTestCertificate } from '@heynixie/network/test-utils';
import { createTestStack } from '../../test-utils/create-test-stack.ts';

export interface SignInDoor {
  readonly url: string;
  readonly origin: string;

  // The certificate that a nixie has to trust to reach it.
  readonly certificate: string;
}

// An address on this machine with the site where you sign in to it, which the test's end stops. Each
// other request goes to answerServer, with the token that the site handed out last. It is on https,
// because nixie signs in nowhere else.
export async function startSignInDoor(
  answerServer: (request: Request, token: string) => Promise<Response>,
): Promise<SignInDoor> {
  const stack = createTestStack();

  const tls = await createTestCertificate(['localhost']);

  const door = Bun.serve({
    // nixie takes the IPv4 address of a name that has both, and the server would take the first.
    hostname: '127.0.0.1',
    port: 0,
    tls,
    fetch: (request) => answerRequest(request),
  });

  stack.defer(() => door.stop(true));

  const origin = `https://localhost:${String(door.port)}`;
  const url = `${origin}/mcp`;
  const site = createSignInSite({ serverURL: url, origin });

  const answerRequest = async (request: Request): Promise<Response> => {
    const answer = await site.answerRequest(request);

    return answer ?? answerServer(request, site.readToken());
  };

  return { url, origin, certificate: tls.cert };
}

import { createSignInSite } from './create-sign-in-site.ts';

type FindSite = (hostname: string) => ((request: Request) => Promise<Response>) | undefined;

const ACCOUNTS = 'accounts.example';
const TOKEN = 'pear-pear-pear-pear';

// The servers of a test, each with a description of where you sign in to it, and the one site where you
// do, which hands out the same token each time. A server gets only the requests that carry a token.
export function withSignInSites(findServer: FindSite): FindSite {
  return (hostname) => {
    const answerServer = findServer(hostname) ?? null;
    const site = createSignInSite({ serverURL: `https://${hostname}/mcp`, token: TOKEN });

    const answerRequest = async (request: Request): Promise<Response> => {
      const answer = await site.answerRequest(request);

      if (answer !== null) {
        return answer;
      }

      return answerServer === null || !request.headers.has('authorization')
        ? new Response('no', { status: 401 })
        : answerServer(request);
    };

    return answerServer === null && hostname !== ACCOUNTS ? undefined : answerRequest;
  };
}

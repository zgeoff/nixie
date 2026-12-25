import { createStandIn } from '@heynixie/mcp/test-utils';
import type { StandIn, StandInOptions } from '@heynixie/mcp/test-utils';
import { startSignInDoor } from './start-sign-in-door.ts';
import type { SignInDoor } from './start-sign-in-door.ts';

export type StandInServer = SignInDoor & Omit<StandIn, 'answerRequest' | 'setKey'>;

// The stand-in on this machine, behind a site that hands out its tokens.
export async function startStandInServer(
  options: Omit<StandInOptions, 'key'>,
): Promise<StandInServer> {
  const { answerRequest, setKey, ...standIn } = createStandIn({ ...options, key: 'none yet' });

  const door = await startSignInDoor((request, token) => {
    setKey(token);

    return answerRequest(request);
  });

  return { ...standIn, ...door };
}

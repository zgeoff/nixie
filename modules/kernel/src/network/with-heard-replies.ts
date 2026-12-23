import { toWatchedReply } from './to-watched-reply.ts';
import type { FeatureNetwork } from './types.ts';

// Calls noteHeard as each request starts, when its reply begins, and at each of the reply's bytes
// after that. A socket's messages count for nothing.
export function withHeardReplies(network: FeatureNetwork, noteHeard: () => void): FeatureNetwork {
  const waitForByte = async <T>(wait: Promise<T>): Promise<T> => {
    const heard = await wait;

    noteHeard();

    return heard;
  };

  const send: FeatureNetwork['fetch'] = async (url, init) => {
    noteHeard();

    const reply = await waitForByte(network.fetch(url, init));

    return toWatchedReply(reply, waitForByte);
  };

  return { fetch: send, connect: network.connect };
}

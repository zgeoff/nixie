import { onTestFinished } from 'bun:test';
import { createStandIn } from './create-stand-in.ts';
import type { StandIn, StandInOptions } from './create-stand-in.ts';

export interface StandInServer extends StandIn {
  readonly url: string;
  readonly origin: string;
}

// The stand-in on a port of this machine, which the test's end stops.
export function startStandInServer(options: StandInOptions): StandInServer {
  const standIn = createStandIn(options);
  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: standIn.answerRequest });

  onTestFinished(() => site.stop(true));

  const origin = `http://127.0.0.1:${String(site.port)}`;

  return { ...standIn, url: `${origin}/mcp`, origin };
}

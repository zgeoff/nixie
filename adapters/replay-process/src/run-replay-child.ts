// The process that holds the engine. It has no environment of nixie's, answers one request at a time,
// and leaves when nixie does.
import { makeReplay } from '@heynixie/replay';
import { loadEngine } from './load-engine.ts';
import type { ReplayRequest } from './types.ts';

const engine = await loadEngine();

const replay = makeReplay(engine);

process.on('message', async (request: ReplayRequest) => {
  const next = await replay(request.script, request.history);

  process.send?.(next);
});

process.on('disconnect', () => {
  process.exit(0);
});

process.send?.('ready');

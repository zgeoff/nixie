import { makeReplay } from '@heynixie/script-replay';
import { parseReplayJob } from '../protocol/parse-replay-job.ts';

// The build puts the engine here, so the sandbox gets one file.
declare const SCRIPT_ENGINE_BASE64: string;

// Replays the one script that comes on stdin, and writes what came of it to stdout.
export async function runReplayChild(): Promise<void> {
  const engine = await WebAssembly.compile(Uint8Array.fromBase64(SCRIPT_ENGINE_BASE64));
  const text = await Bun.stdin.text();

  const job = parseReplayJob(text);
  const replay = makeReplay(engine, { now: () => performance.now() });

  const next = await replay(job.script, job.heard, new AbortController().signal);

  await Bun.write(Bun.stdout, JSON.stringify(next));
}

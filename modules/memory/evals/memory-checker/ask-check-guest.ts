import type { CheckRequest } from '@heynixie/wire/fetch';
import {
  decodeTurnFrame,
  encodeFrame,
  makeFrameDecoder,
  turnFrameLimitBytes,
} from '@heynixie/wire/guest';
import { z } from 'zod';

export interface AskCheckGuestParams {
  readonly entryPath: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly request: CheckRequest;
  readonly signal: AbortSignal;
}

// JSON framing drops an undefined output, so a successful query without structured output arrives
// with no output field. The reply keeps its cost, and the checker classifies the answer unreadable.
const guestReplySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('answer'),
    output: z.unknown().optional(),
    costUSD: z.number(),
    durationMs: z.number().nonnegative(),
    apiMs: z.number().nonnegative(),
  }),
  z.object({ kind: z.literal('failed'), reason: z.string() }),
]);

type GuestReply = z.infer<typeof guestReplySchema>;

// Runs one check in a child process that speaks the check guest's frame protocol, and reads the
// whole reply, cost included. The child leads a process group of its own, because the guest starts
// the CLI as a grandchild. Whatever ends the call, the group ends with it.
export async function askCheckGuest(params: AskCheckGuestParams): Promise<GuestReply> {
  const child = Bun.spawn({
    cmd: [process.execPath, params.entryPath],
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
    detached: true,
    env: params.env,
  });

  const stopGroup = (): void => {
    removeProcessGroup(child.pid);
  };

  params.signal.addEventListener('abort', stopGroup, { once: true });

  try {
    if (params.signal.aborted) {
      stopGroup();
    }

    const requestBytes = new TextEncoder().encode(JSON.stringify(params.request));

    await child.stdin.write(encodeFrame(requestBytes));
    await child.stdin.end();

    return await readReplyFrame(child.stdout);
  } finally {
    params.signal.removeEventListener('abort', stopGroup);

    stopGroup();
  }
}

// A group with no process left is the goal, so a kill that finds none is no error.
function removeProcessGroup(groupID: number): void {
  try {
    process.kill(-groupID, 'SIGKILL');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) {
      throw error;
    }
  }
}

async function readReplyFrame(output: ReadableStream<Uint8Array>): Promise<GuestReply> {
  const decode = makeFrameDecoder(turnFrameLimitBytes);

  for await (const chunk of output) {
    const [message] = decode(chunk);

    if (message !== undefined) {
      return decodeTurnFrame(guestReplySchema, message);
    }
  }

  throw new Error('the check guest sent no reply');
}

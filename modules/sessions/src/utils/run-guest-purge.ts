import type { Harness } from '@heynixie/models';
import type { ExecStream, GuestCommand, Sandbox } from '@heynixie/sandbox';
import type { GuestFrame } from '@heynixie/wire/guest';
import {
  decodeTurnFrame,
  encodeHostFrame,
  guestFrameSchema,
  turnFrameLimitBytes,
} from '@heynixie/wire/guest';

export interface GuestPurgeSpec {
  readonly harness: Harness;
  readonly sandbox: Sandbox;
  readonly command: GuestCommand;
}

// The loop step's guest keeps no session state, because the host holds its transcript, so a
// harness record with roles has nothing in its sandbox to purge.
export async function runGuestPurge(spec: GuestPurgeSpec): Promise<void> {
  if (spec.harness.roles !== null) {
    return;
  }

  const stream = await spec.sandbox.spawn({
    argv: spec.command.argv,
    env: spec.command.env,
    maxMessageBytes: turnFrameLimitBytes,
  });

  const frames = await readPurgeFrames(stream, spec.harness);
  const exit = await stream.exit;

  if (!frames.some((frame) => frame.type === 'purged')) {
    const failed = frames.find((frame) => frame.type === 'failed');

    const stderr = new TextDecoder().decode(exit.stderr.bytes);

    throw new Error(
      `the ${spec.harness.guest.package} guest did not remove its session state: ${failed?.detail ?? stderr}`,
    );
  }
}

async function readPurgeFrames(
  stream: ExecStream,
  harness: Harness,
): Promise<readonly GuestFrame[]> {
  const frames: GuestFrame[] = [];

  try {
    await stream.send(encodeHostFrame(harness.capabilities, { type: 'purge' }));

    for await (const message of stream.messages) {
      frames.push(decodeTurnFrame(guestFrameSchema, message));
    }
  } catch (error) {
    await stream.stop();

    throw error;
  }

  return frames;
}

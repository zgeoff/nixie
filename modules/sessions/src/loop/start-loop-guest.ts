import type { GuestCommand, Sandbox } from '@heynixie/sandbox';
import { turnFrameLimitBytes } from '@heynixie/wire/guest';
import { loopGuestEnvironment, loopGuestFrameSchema } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import type { LoopGuest } from './types';

// Runs the command in the sandbox with a clean environment, and checks each frame the guest sends.
export async function startLoopGuest(
  sandbox: Pick<Sandbox, 'spawn'>,
  command: GuestCommand,
): Promise<LoopGuest> {
  const stream = await sandbox.spawn({
    argv: buildLaunchArgv(command),
    env: command.env,
    maxMessageBytes: turnFrameLimitBytes,
  });

  const encoder = new TextEncoder();

  return {
    send: (frame) => stream.send(encoder.encode(JSON.stringify(frame))),
    frames: readGuestFrames(stream.messages),
    stop: async () => {
      await stream.stop();
    },
  };
}

// The provider SDKs read keys, custom headers and log settings from the environment as their
// modules load, before the guest's own code runs. So the shell clears the sandbox's environment and
// starts the guest with only the variables of the list that the sandbox set.
const launchScript = [
  `for name in ${loopGuestEnvironment.variableNames.join(' ')}; do`,
  String.raw`  eval "isSet=\${$name+1}"`,
  String.raw`  if [ -n "$isSet" ]; then eval "value=\$$name"; set -- "$name=$value" "$@"; fi`,
  'done',
  'exec env -i "$@"',
].join('\n');

// The guest's argv after the shell's, with the guest's own variable before it, which env sets. Bun
// loads a .env file from the working folder, which the sandbox can write, so the flag that stops it
// goes straight after Bun, before the file, where Bun would hand it to the guest instead.
function buildLaunchArgv(command: GuestCommand): readonly string[] {
  const marker = loopGuestEnvironment.marker;
  const [runtime, ...rest] = command.argv;

  invariant(runtime !== undefined, 'the loop guest command has no argv');

  return [
    'sh',
    '-c',
    launchScript,
    'sh',
    `${marker.name}=${marker.value}`,
    runtime,
    '--no-env-file',
    ...rest,
  ];
}

const decoder = new TextDecoder();

// Ends when the process closes its output. A frame that fails its schema rejects the read, and the
// step reads that as a failure of the guest.
async function* readGuestFrames(messages: AsyncIterable<Uint8Array>): AsyncGenerator {
  for await (const message of messages) {
    const parsed = loopGuestFrameSchema.safeParse(parseJSON(decoder.decode(message)));

    if (!parsed.success) {
      throw new Error('the guest sent a frame that fails its schema');
    }

    yield parsed.data;
  }
}

function parseJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return null;
  }
}

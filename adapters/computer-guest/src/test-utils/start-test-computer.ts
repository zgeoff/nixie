import { onTestFinished } from 'bun:test';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { $ } from 'bun';
import type { WireClient } from './create-wire-client.ts';
import { createWireClient } from './create-wire-client.ts';

// The computer image that these tests start, which a local build makes.
export const COMPUTER_IMAGE = process.env['NIXIE_COMPUTER_IMAGE'];

export interface TestBridge extends WireClient {
  // closes the bridge's input, and resolves once it has ended
  readonly close: () => Promise<number>;
}

export interface BridgeSettings {
  // how long the guest that this bridge starts runs on with nobody connected
  readonly idleMs?: number;
}

export interface TestComputer {
  readonly openBridge: (options?: BridgeSettings) => TestBridge;

  // runs a command as root, and gives what it printed
  readonly run: (command: string) => Promise<string>;

  // what the site got, each as the port it left by, its address and its cookies
  readonly readArrived: () => Promise<readonly string[]>;
  readonly readGuestLog: () => Promise<string>;
}

// A cgroup gives its children a memory limit only once it holds no process itself.
const MEMORY_CONTROLLER_COMMAND = [
  'mkdir --parents /sys/fs/cgroup/rest',
  'for pid in $(cat /sys/fs/cgroup/cgroup.procs); do echo $pid > /sys/fs/cgroup/rest/cgroup.procs; done',
  'echo +memory > /sys/fs/cgroup/cgroup.subtree_control',
].join('; ');

// A container of the computer image with no network but a proxy and one site of its own.
export async function startTestComputer(): Promise<TestComputer> {
  const started =
    await $`docker run --detach --init --privileged --network none --entrypoint sleep ${COMPUTER_IMAGE} infinity`.text();

  const id = started.trim();

  onTestFinished(async () => {
    await $`docker rm --force --volumes ${id}`.quiet();
  });

  await $`docker cp ${Bun.fileURLToPath(new URL('run-image-network.ts', import.meta.url))} ${id}:/opt/network.ts`.quiet();
  await $`docker exec --detach ${id} bun /opt/network.ts`.quiet();

  const run = async (command: string): Promise<string> => {
    const ran = await $`docker exec ${id} bash -c ${command}`.nothrow().quiet();

    return `${ran.stdout.toString()}${ran.stderr.toString()}`.trim();
  };

  await run(MEMORY_CONTROLLER_COMMAND);

  await waitFor(async () => {
    const answer = await run('curl --silent http://127.0.0.1:8902/');

    if (!answer.startsWith('{')) {
      throw new Error('the network is not up yet');
    }
  });

  return {
    run,
    openBridge: (options = {}) => {
      const extra = options.idleMs === undefined ? [] : [`--idle-ms=${String(options.idleMs)}`];

      const bridge = Bun.spawn(
        ['docker', 'exec', '--interactive', id, 'bun', '/opt/nixie/guest.js', 'connect', ...extra],
        { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' },
      );

      onTestFinished(() => {
        bridge.kill();
      });

      const client = createWireClient((bytes) => {
        bridge.stdin.write(bytes);
        bridge.stdin.flush();
      });

      ignoreRejection(readOutput(bridge.stdout, client), 'the test reads what came before the end');

      return {
        ...client,
        close: async () => {
          await bridge.stdin.end();

          return await bridge.exited;
        },
      };
    },
    readArrived: async () => {
      const text = await run('curl --silent http://127.0.0.1:8902/');

      const answer: unknown = JSON.parse(text);

      return answer !== null && typeof answer === 'object' && 'arrived' in answer
        ? toLines(answer.arrived)
        : [];
    },
    readGuestLog: () => run('cat /run/nixie-guest/guest.log'),
  };
}

async function readOutput(output: ReadableStream<Uint8Array>, client: WireClient): Promise<void> {
  for await (const chunk of output) {
    client.receive(chunk);
  }
}

function toLines(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

import { isIPv4 } from 'node:net';
import { fileURLToPath } from 'node:url';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { $ } from 'bun';
import invariant from 'tiny-invariant';

const PORT = 8080;
const entry = fileURLToPath(new URL('answer-private-tool-request.ts', import.meta.url));

export async function startPrivateToolServer() {
  const name = `nixie-verify-tool-server-${crypto.randomUUID()}`;
  const mount = `type=bind,source=${entry},target=/fixture.ts,readonly`;

  await $`docker run --detach --rm --pull never --network bridge --name ${name} --mount ${mount} ${TEST_IMAGE} bun /fixture.ts ${PORT}`.quiet();

  const stop = async (): Promise<void> => {
    await $`docker stop --time 0 ${name}`.quiet();
  };

  try {
    const format = '{{.NetworkSettings.Networks.bridge.IPAddress}}';

    const result = await $`docker inspect --format ${format} ${name}`.text();

    const address = result.trim();

    invariant(isIPv4(address), 'the tool server container needs an IPv4 bridge address');

    return { url: `http://${address}:${String(PORT)}/mcp`, stop };
  } catch (error) {
    await stop();

    throw error;
  }
}

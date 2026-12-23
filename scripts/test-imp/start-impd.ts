import { appendFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import rootPackage from '../../package.json';

// ubuntu with curl, from Google's cache of Docker Hub, because Docker Hub limits a runner's
// anonymous pulls
const GUEST_IMAGE = 'mirror.gcr.io/library/buildpack-deps:24.04-curl';
const IMAGE_NAME = 'nixie-test';
const NEXT_IMAGE_NAME = 'nixie-test-next';
const IMPD_PORT = 7070;

// Installs impd on a throwaway GitHub-hosted runner with impz's own bootstrap script, at the
// version of the client that nixie pins, and hands the imp tests its URL, its token and its images.
async function main(): Promise<void> {
  const githubEnv = process.env['GITHUB_ENV'];
  const runnerTemp = process.env['RUNNER_TEMP'];

  if (githubEnv === undefined || runnerTemp === undefined) {
    console.error('start-impd.ts changes the machine it runs on, so it runs only on a CI runner');

    process.exitCode = 2;

    return;
  }

  const version = rootPackage.workspaces.catalog['@impz/client'];
  const bootstrap = join(runnerTemp, 'bootstrap.sh');

  await $`curl -fsSL --retry 3 -o ${bootstrap} ${`https://raw.githubusercontent.com/zgeoff/impz/v${version}/deploy/bootstrap.sh`}`;

  // The health check would wait for an image from Docker Hub that no test uses. No firewall: the
  // tests check that impd's own policy keeps a guest from this machine.
  await $`sudo bash ${bootstrap} --yes --loop-file /srv/imp.xfs --loop-size 20 --host-firewall none --ipv6 off --skip-health`;
  await $`curl -fsS --retry 60 --retry-delay 1 --retry-all-errors ${`http://127.0.0.1:${String(IMPD_PORT)}/health`}`;

  for (const name of [IMAGE_NAME, NEXT_IMAGE_NAME]) {
    // one after the other, so the second add reuses what the first pulled
    await $`sudo podman exec imp-host impz image add ${GUEST_IMAGE} --name ${name}`;
  }

  const token = await $`sudo cat /var/lib/imp/token`.text();

  // The runner hides the token from every later line of the log.
  console.log(`::add-mask::${token.trim()}`);

  // The container's own address, where impd listens. The unit publishes impd on this machine's
  // loopback too, but a guest's 127.0.0.1 is the guest itself, so that URL would prove nothing
  // about what a guest can reach.
  const inspected =
    await $`sudo podman inspect -f ${'{{.NetworkSettings.IPAddress}}'} imp-host`.text();

  const impdAddress = inspected.trim();

  if (impdAddress === '') {
    throw new Error('the imp-host container has no address of its own');
  }

  const hostAddresses = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === 'IPv4' && !address.internal)
    .map((address) => address.address);

  const values = {
    NIXIE_IMP_TEST_URL: `http://${impdAddress}:${String(IMPD_PORT)}`,
    NIXIE_IMP_TEST_TOKEN: token.trim(),
    NIXIE_IMP_TEST_IMAGE: IMAGE_NAME,
    NIXIE_IMP_TEST_NEXT_IMAGE: NEXT_IMAGE_NAME,
    NIXIE_IMP_TEST_HOST_ADDRESSES: hostAddresses.join(','),
  };

  appendFileSync(
    githubEnv,
    Object.entries(values)
      .map(([name, value]) => `${name}=${value}\n`)
      .join(''),
  );
}

if (import.meta.main) {
  await main();
}

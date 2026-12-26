import { appendFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import rootPackage from '../../package.json';
import { buildImpTestEnv } from './build-imp-test-env.ts';

// ubuntu 24.04 with curl, from Google's cache of Docker Hub, because Docker Hub limits a runner's
// anonymous pulls
const GUEST_IMAGE =
  'mirror.gcr.io/library/buildpack-deps@sha256:02a8f5c7f6c0ffcc3241a0eb1680adead4a96b9ddec0917a1b0ec0642333f8c7';

const IMAGE_NAME = 'nixie-test';
const NEXT_IMAGE_NAME = 'nixie-test-next';
const IMPD_PORT = '7070';

// Installs impd on a throwaway GitHub-hosted runner with impz's own bootstrap script, at the
// version of the client that nixie pins, because a client refuses an impd of another major version.
// Then it hands the job's later steps what the imp tests need.
async function runCLI(): Promise<void> {
  const githubEnv = process.env['GITHUB_ENV'];
  const runnerTemp = process.env['RUNNER_TEMP'];

  if (githubEnv === undefined || runnerTemp === undefined) {
    console.error('start-impd.ts installs a service as root, so it runs only on a GitHub runner');

    process.exitCode = 2;

    return;
  }

  const version = rootPackage.workspaces.catalog['@impz/client'];
  const bootstrapURL = `https://raw.githubusercontent.com/zgeoff/impz/v${version}/deploy/bootstrap.sh`;
  const bootstrapPath = join(runnerTemp, 'bootstrap.sh');

  await $`curl -fsSL --retry 3 -o ${bootstrapPath} ${bootstrapURL}`;

  // The script's health check waits for an image from Docker Hub that no test uses. With no
  // firewall on this machine, only impd's own policy can keep a guest from it, which the tests check.
  await $`sudo bash ${bootstrapPath} --yes --loop-file /srv/imp.xfs --loop-size 20 --host-firewall none --ipv6 off --skip-health`;
  await $`curl -fsS --retry 60 --retry-delay 1 --retry-all-errors ${`http://127.0.0.1:${IMPD_PORT}/health`}`;
  await $`sudo podman exec imp-host impz images add ${GUEST_IMAGE} --name ${IMAGE_NAME}`;
  await $`sudo podman exec imp-host impz images add ${GUEST_IMAGE} --name ${NEXT_IMAGE_NAME}`;

  const printedToken = await $`sudo cat /var/lib/imp/token`.text();

  const token = printedToken.trim();

  // The runner hides the token from every later line of the log.
  console.log(`::add-mask::${token}`);

  // The tests reach impd at its container's own address. impd answers on this machine's loopback
  // too, but a guest's 127.0.0.1 is the guest itself, so a test that a guest can't reach that URL
  // would pass whatever impd's policy did.
  const printedAddress =
    await $`sudo podman inspect -f ${'{{.NetworkSettings.IPAddress}}'} imp-host`.text();

  const address = printedAddress.trim();

  if (address === '') {
    throw new Error('the imp-host container has no address of its own');
  }

  const env = buildImpTestEnv({
    impdURL: `http://${address}:${IMPD_PORT}`,
    token,
    image: IMAGE_NAME,
    nextImage: NEXT_IMAGE_NAME,
    interfaces: networkInterfaces(),
  });

  appendFileSync(githubEnv, env);
}

if (import.meta.main) {
  await runCLI();
}

import { $ } from 'bun';

// where the computer's image starts its browser
const LAUNCHER = '/usr/local/bin/nixie-chromium';

// Give each check a separate tag. Another worktree can build a different guest before
// the first desktop action starts the container.
export async function createShopComputerImage(image: string) {
  const name = `nixie-verify-computer:${crypto.randomUUID()}`;

  const dockerfile = `FROM ${image}
RUN mv ${LAUNCHER} ${LAUNCHER}-own \\
  && printf '#!/bin/sh\\nexec ${LAUNCHER}-own --ignore-certificate-errors "$@"\\n' > ${LAUNCHER} \\
  && chmod 755 ${LAUNCHER}
`;

  await $`docker build --quiet --tag ${name} - < ${new Response(dockerfile)}`.quiet();

  let handedOff = false;

  return {
    name,
    handOffRemoval: () => {
      handedOff = true;
    },
    [Symbol.asyncDispose]: async () => {
      if (!handedOff) {
        await $`docker image rm ${name}`.quiet();
      }
    },
  };
}

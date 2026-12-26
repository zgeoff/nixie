import { $ } from 'bun';

// where the computer's image starts its browser
const LAUNCHER = '/usr/local/bin/nixie-chromium';

// Makes the image that a check runs the computer in: the one given, with a browser that takes the
// shop's own certificate, which no authority signed. Returns its name.
export async function writeShopComputerImage(image: string, name: string): Promise<string> {
  const dockerfile = `FROM ${image}
RUN mv ${LAUNCHER} ${LAUNCHER}-own \\
  && printf '#!/bin/sh\\nexec ${LAUNCHER}-own --ignore-certificate-errors "$@"\\n' > ${LAUNCHER} \\
  && chmod 755 ${LAUNCHER}
`;

  await $`docker build --quiet --tag ${name} - < ${new Response(dockerfile)}`.quiet();

  return name;
}

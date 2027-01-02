import { expect, onTestFinished, test } from 'bun:test';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { $ } from 'bun';
import { createShopComputerImage } from './create-shop-computer-image.ts';

test("it has the browser take the shop's certificate, and keeps every other switch", async () => {
  const id = crypto.randomUUID();
  const base = `verify-test-base:${id}`;

  onTestFinished(async () => {
    await $`docker image rm ${base}`.quiet();
  });

  // a launcher that says what it was started with
  const dockerfile = `FROM ${TEST_IMAGE}
RUN printf '#!/bin/sh\\nprintf "%%s\\\\n" "$@"\\n' > /usr/local/bin/nixie-chromium && chmod 755 /usr/local/bin/nixie-chromium
`;

  await $`docker build --quiet --tag ${base} - < ${new Response(dockerfile)}`.quiet();

  await using image = await createShopComputerImage(base);

  {
    await using other = await createShopComputerImage(base);

    expect(other.name).not.toBe(image.name);
  }

  const started =
    await $`docker run --rm --network none ${image.name} /usr/local/bin/nixie-chromium ${'--user-data-dir=/home/a b'}`.text();

  expect(started).toBe('--ignore-certificate-errors\n--user-data-dir=/home/a b\n');
});

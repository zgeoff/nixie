import { expect, test } from 'bun:test';
import { buildHostCLIArgv } from './build-host-cli-argv';

test("it runs a host command on a preview through the image's own entry script", () => {
  const argv = buildHostCLIArgv('preview', {}, ['reset', '--keep-sessions']);

  expect(argv).toStrictEqual(['/app/preview/run-preview.sh', 'reset', '--keep-sessions']);
});

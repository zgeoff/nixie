// rig.config.ts names this as the build of the nixie program, so rig e2e runs it before the tests.
import { join } from 'node:path';
import { writePageGuest } from '@heynixie/page-reader/write-guest';
import { readRelayScript } from '@heynixie/sandbox-docker/test-utils';
import { guestRouteEntry } from '@heynixie/sandbox/test-utils';
import { scriptCheckEntry } from '@heynixie/script-process';
import { writeScriptGuest } from '@heynixie/script-process/write-guest';
import { sqliteWorkerEntry } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { buildModelGuest } from '../../release/build-model-guest.ts';
import { writeParserBinding } from '../../release/write-parser-binding.ts';

const outdir = join(import.meta.dir, '..', '..', '..', 'dist', 'fault-build');

const [command, guest, scriptGuest, pageGuest] = await Promise.all([
  Bun.build({
    // Bun's bundler does not follow a file that is started by its path, so the SQLite worker and
    // the process sandboxes' preload are entries of their own
    entrypoints: [
      join(import.meta.dir, 'run-fault-nixie.ts'),
      guestRouteEntry,
      sqliteWorkerEntry,
      scriptCheckEntry,
    ],
    outdir,
    naming: '[name].[ext]',
    target: 'bun',
    external: ['onnxruntime-node'],

    // as the release build sets it
    development: true,
  }),
  buildModelGuest(outdir),
  writeScriptGuest(outdir),
  writePageGuest(outdir),
  writeParserBinding(outdir),
  readRelayScript().then((relay) => Bun.write(join(outdir, 'relay.js'), relay)),
]);

invariant(
  command.success && guest.success && scriptGuest.success && pageGuest.success,
  'the test build of nixie did not bundle',
);

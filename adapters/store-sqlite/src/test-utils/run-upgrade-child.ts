// Starts a barn host whose one more migration makes it copy the store first, and kills itself once both
// files of the copy are written, before the copy gets its name. A test starts it by its path with the
// store's path and the count of migrations as one JSON argument.
import { z } from 'zod';
import { startBarnHost } from './start-barn-host.ts';

const argsSchema = z.object({ path: z.string(), sheds: z.number() });
const args = argsSchema.parse(JSON.parse(process.argv[2] ?? ''));

await startBarnHost({
  ...args,
  atMs: 5000,
  retry: { kind: 'never' },
  post: () => Promise.resolve('posted'),
  isUpgradeCopied: true,
  wrap: (store) => ({
    ...store,
    writeCopy: async (request) => {
      const mark = await store.writeCopy(request);

      process.kill(process.pid, 'SIGKILL');

      return mark;
    },
  }),
});

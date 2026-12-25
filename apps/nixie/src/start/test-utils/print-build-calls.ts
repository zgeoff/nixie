import { countCalls } from '@heynixie/kernel/test-utils';
import { systemClock } from '@zgeoff/std';
import { buildNixie } from '../build-nixie.ts';
import { systemIDs } from '../system-ids.ts';
import { buildMockActors } from './build-mock-actors.ts';

// Bun reads its own memory use each time it collects garbage, and a build this big makes it collect
// every time. Only a process that starts with BUN_JSC_useGC=0 counts the calls of the build alone.
const calls = countCalls(() => {
  buildNixie(buildMockActors(), {
    homeZone: 'UTC',
    clock: systemClock,
    ids: systemIDs,
    log: () => {},
  });
});

await Bun.write(Bun.stdout, `${calls}\n`);

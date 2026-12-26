import { setImmediate } from 'node:timers/promises';
import { createFakeDesktop } from '@heynixie/computer/test-utils';
import { createFakeProxies } from '@heynixie/sandboxes/test-utils';
import invariant from 'tiny-invariant';
import type { NixieHost } from '../open-nixie-host.ts';
import { startTestNixie } from './start-test-nixie.ts';
import type { TestNixiePlan } from './start-test-nixie.ts';

// A desktop in memory needs no listening ports. Its guest releases the sandbox while the store is open.
export async function startDesktopNixie(
  stack: AsyncDisposableStack,
  plan: Pick<TestNixiePlan, 'config' | 'deps' | 'network'>,
) {
  const proxies = createFakeProxies();

  const desktop = await createFakeDesktop();

  let nixie: NixieHost | undefined;

  const stop = async () => {
    try {
      // The last action can still have a stay-awake connection opening in the microtask queue.
      await setImmediate();

      desktop.end();

      // The sandbox release reads the inline store in microtasks.
      await setImmediate();
    } finally {
      await nixie?.stop({ graceMs: 0 });
    }
  };

  try {
    const started = await startTestNixie({
      ...plan,
      guestProxies: proxies.guestProxies,
      deps: { ...plan.deps, computer: { runtime: desktop.runtime, image: 'computer:1' } },
    });

    invariant(
      started.kind === 'started',
      () => `the start was refused: ${JSON.stringify(started)}`,
    );

    nixie = started.nixie;

    stack.defer(stop);

    return { desktop, nixie, proxies };
  } catch (error) {
    await stop();

    throw error;
  }
}

import { onTestFinished } from 'bun:test';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { SANDBOX_ID_LABEL } from '../constants.ts';
import { buildImpPort } from '../port/build-imp-port.ts';
import { startImpRuntime } from '../runtime/start-imp-runtime.ts';
import { toImpName } from '../runtime/to-imp-name.ts';
import type { ImpPort } from '../types.ts';

export interface TestRuntime {
  readonly runtime: SandboxRuntime;
  readonly port: ImpPort;

  // The name of the imp that the runtime holds under the sandbox ID.
  readonly toImpName: (id: string) => string;

  // The image and state of each imp that impd holds for this test, sorted.
  readonly listHeld: () => Promise<readonly string[]>;
}

// The imp runtime on the real impd that the imp lane names. A test host draws the same sandbox IDs
// in every test, so each test's IDs carry a prefix of its own, and tests that share the impd never
// share an imp. The end of the test destroys every imp it made.
export async function setupTestRuntime(): Promise<TestRuntime> {
  const port = buildImpPort({
    url: process.env['NIXIE_IMP_TEST_URL'] ?? '',
    token: process.env['NIXIE_IMP_TEST_TOKEN'] ?? '',
  });

  const imp = await startImpRuntime({ port, images: [] });

  // impd takes a label value of at most 63 characters, and a test host's ID holds 36.
  const prefix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const toID = (id: string): string => `${prefix}-${id}`;

  const made = new Set<string>();

  onTestFinished(async () => {
    await Promise.all([...made].map((id) => imp.destroy(id)));
  });

  return {
    port,
    toImpName: (id) => toImpName(toID(id)),
    listHeld: async () => {
      const imps = await port.listImps();

      return imps
        .filter((row) => row.labels[SANDBOX_ID_LABEL]?.startsWith(`${prefix}-`) === true)
        .map((row) => `${row.image} ${row.state}`)
        .toSorted();
    },
    runtime: {
      networks: imp.networks,
      create: (id, spec, answer, forwards) => {
        made.add(toID(id));

        return imp.create(toID(id), spec, answer, forwards);
      },
      open: (id, spec, answer, forwards) => imp.open(toID(id), spec, answer, forwards),
      sleep: (id) => imp.sleep(toID(id)),
      destroy: (id) => imp.destroy(toID(id)),
      ping: imp.ping,
      takeImage: imp.takeImage,
    },
  };
}

import type { SandboxRuntime } from '@heynixie/sandbox';

// Wait for every removal before the next test starts, even when Docker refuses one.
export async function destroyTestSandboxes(
  made: ReadonlySet<string>,
  destroy: SandboxRuntime['destroy'],
): Promise<void> {
  const results = await Promise.allSettled(
    [...made].map(async (id) => {
      await destroy(id);
    }),
  );

  const failures: unknown[] = [];

  for (const result of results) {
    if (result.status === 'rejected') {
      failures.push(result.reason);
    }
  }

  if (failures.length === 1) {
    throw failures[0];
  }

  if (failures.length > 1) {
    throw new AggregateError(failures, 'Docker failed to remove test sandboxes');
  }
}

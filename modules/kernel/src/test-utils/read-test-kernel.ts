import invariant from 'tiny-invariant';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { OperationMap } from '../types.ts';
import type { TestHost } from './start-test-host.ts';
import { testKernelContexts } from './test-kernel-contexts.ts';

// Runs kernel code in one of the test host's own kernel read transactions, for a test of a kernel
// read that no operation reaches with the arguments the test needs.
export function readTestKernel<Ops extends OperationMap, T>(
  testHost: TestHost<Ops>,
  work: (context: KernelContext, ktx: KernelReadTx) => Promise<T>,
): Promise<T> {
  const context = testKernelContexts.get(testHost);

  invariant(context !== undefined, 'a test host from startTestHost holds its kernel context');

  return context.read((ktx) => work(context, ktx));
}

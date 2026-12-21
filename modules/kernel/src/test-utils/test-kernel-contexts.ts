import type { KernelContext } from '../kernel-parts.ts';

// The kernel context under each test host that started it, kept off the exported test host so only
// the kernel's own tests reach it.
export const testKernelContexts = new WeakMap<object, KernelContext>();

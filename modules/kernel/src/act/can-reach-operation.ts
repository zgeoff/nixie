import type { InstalledOperation, KernelContext } from '../kernel-parts.ts';

export function canReachOperation(
  context: Pick<KernelContext, 'operationsFor' | 'operations'>,
  caller: string,
  installed: InstalledOperation,
): boolean {
  const allowed = context.operationsFor(caller);

  return installed.broughtBy === null
    ? allowed.includes(installed.name)
    : allowed.some((name) => context.operations.findBringer(name) === installed.broughtBy);
}

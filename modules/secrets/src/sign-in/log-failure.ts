import type { ServiceContext } from '@heynixie/kernel';

// The class of the error alone, because its message may hold words of a feature or a provider.
export function logFailure(context: ServiceContext, event: string, error: unknown): void {
  context.log(event, { error: error instanceof Error ? error.name : 'unknown' }, 'error');
}

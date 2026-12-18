import type { RuntimeSpec } from '@heynixie/sandbox';
import type { SandboxKind } from './types.ts';

export function toRuntimeSpec(kind: SandboxKind): RuntimeSpec {
  return { image: kind.image, limits: kind.limits, network: kind.network ?? 'none' };
}

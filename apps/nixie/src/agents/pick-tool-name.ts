import { KERNEL_TOOL_NAMES } from '@heynixie/kernel';
import type { Feature } from '@heynixie/kernel';

const KERNEL_NAMES: ReadonlyMap<string, string> = new Map(Object.entries(KERNEL_TOOL_NAMES));

export function pickToolName(operation: string, operations: Feature['operations']): string {
  return (
    operations[operation]?.toolName ??
    KERNEL_NAMES.get(operation) ??
    operation.replaceAll(/[.-]/gu, '_')
  );
}

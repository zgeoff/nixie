import type { OperationCall, WebModule } from '../../system/modules/types.ts';
import type { ShownPurpose } from './types.ts';

export function buildPermission(
  modules: readonly WebModule<string>[],
  use: ShownPurpose,
  connectionID: string,
): OperationCall | null {
  if (use.allowOperation === 'models.allow') {
    return { operation: 'models.allow', input: { connectionID, purpose: use.id } };
  }

  const consumer = modules.find((item) => item.accountUse?.purpose === use.id)?.accountUse;
  const action = consumer?.allow?.(connectionID);

  return action?.operation === use.allowOperation ? action : null;
}

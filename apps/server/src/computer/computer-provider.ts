import type { ServerPartValues } from '../part/server-part-values';
import { startComputerPart } from '../part/start-computer-part';
import type { PartDeclaration } from '../types';

export const computerProvider: PartDeclaration<ServerPartValues, 'computer'> = {
  name: 'computer',
  feature: 'computer',
  needs: ['inputs', 'context', 'sandbox_adapter'],
  images: () => ['computer'],
  start: (parts) =>
    startComputerPart({
      options: parts.get('inputs').options,
      adapter: parts.get('sandbox_adapter'),
      log: parts.get('context').apiContext.log,
      definitions: parts.get('context').apiContext.definitions,
    }),
};

import { createDisposableUse } from './create-disposable-use.ts';
import { createPersistentUse } from './create-persistent-use.ts';
import { createSandboxesService } from './create-sandboxes-service.ts';

// The distribution turns the service on with sandboxes.create(), and a feature lists a kind with
// sandboxes.persistent() or sandboxes.disposable().
export const sandboxes = {
  create: createSandboxesService,
  persistent: createPersistentUse,
  disposable: createDisposableUse,
} as const;

import type { OperationName } from '@heynixie/contract';
import type { OperationCall, ReadAct, WebModule } from '../../system/modules/types.ts';
import { buildPermission } from './build-permission.ts';
import { namePurpose } from './name-purpose.ts';
import type { AccountSetup, ShownProvider } from './types.ts';

interface SetupStep {
  readonly label: string;
  readonly operation: OperationName;
  readonly build: (read: ReadAct) => Promise<OperationCall>;
}

// The presses that a new account still takes: each use the user allowed, then each model they chose.
export function collectSetupSteps(
  modules: readonly WebModule<string>[],
  provider: ShownProvider,
  setup: AccountSetup,
): SetupStep[] {
  const steps: SetupStep[] = [];
  const connectionID = setup.connectionID;

  for (const use of provider.purposes) {
    if (!setup.allowed.includes(use.id)) {
      continue;
    }

    const action = buildPermission(modules, use, connectionID);

    if (action !== null) {
      steps.push({
        label: `Allow ${namePurpose(use.id).toLowerCase()}`,
        operation: action.operation,
        build: () => Promise.resolve(action),
      });
    }
  }

  for (const [purpose, model] of Object.entries(setup.choices)) {
    if (model === '') {
      continue;
    }

    const label = `Choose ${model} for ${namePurpose(purpose).toLowerCase()}`;
    const choice = { connectionID, provider: provider.id, model };
    const consumer = modules.find((item) => item.accountUse?.purpose === purpose)?.accountUse;

    if (consumer !== undefined) {
      steps.push({
        label,
        operation: consumer.change,
        build: (read) => consumer.choose({ ...choice, name: setup.profile.trim() }, read),
      });
    } else if (purpose === 'conversation' || purpose === 'activity') {
      const input = purpose === 'activity' ? { small: choice } : { conversation: choice };

      steps.push({
        label,
        operation: 'models.choose',
        build: () => Promise.resolve({ operation: 'models.choose', input }),
      });
    }
  }

  return steps;
}

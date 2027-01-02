import type { OperationName } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { runRead } from '../../system/act/run-read.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import type { OperationCall, ReadAct, WebModule } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildPermission } from './build-permission.ts';
import { namePurpose } from './name-purpose.ts';
import type { AccountSetup, ShownConnection, ShownProvider } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';

interface PendingSetupProps {
  readonly setup: AccountSetup;
  readonly provider: ShownProvider;
  readonly account: ShownConnection | undefined;
  readonly onClose: () => void;
}

// Only the non-secret choices survive the form. The response names the one account to finish.
export function PendingSetup(props: PendingSetupProps): ReactNode {
  const setup = props.setup;
  const provider = props.provider;
  const account = props.account;
  const onClose = props.onClose;
  const modules = useWebModules();
  const [steps] = useState(() => buildSteps(modules, provider, setup));
  const [index, setIndex] = useState(0);
  const step = steps[index];

  if (setup.pending && account?.state !== 'connected') {
    return (
      <div className={pageStyles.actions}>
        <p role="status">
          {account?.signIn?.state === 'failed' ? 'Setup stopped.' : 'Waiting for sign-in.'} No
          permissions or choices have changed.
        </p>
        {step !== undefined && account?.signIn?.state !== 'failed' ? (
          <p>
            Keep this page open to finish setup. If you leave, you can set permissions and choose
            models later.
          </p>
        ) : null}
        <button type="button" className={pageStyles.button} onClick={onClose}>
          Skip remaining steps
        </button>
      </div>
    );
  }

  if (step === undefined) {
    return (
      <p role="status">
        {setup.label} connected. {index === 0 ? 'No permissions added.' : 'Setup complete.'}
      </p>
    );
  }

  return (
    <>
      {steps.slice(0, index).map((done) => (
        <p className={pageStyles.muted} key={done.label}>
          {done.label} complete.
        </p>
      ))}
      <SetupStep
        key={step.label}
        step={step}
        setup={setup}
        onClose={onClose}
        onDone={() => {
          setIndex(index + 1);
        }}
      />
    </>
  );
}

interface Step {
  readonly label: string;
  readonly operation: OperationName;
  readonly build: (read: ReadAct) => Promise<OperationCall>;
}

function buildSteps(
  modules: readonly WebModule<string>[],
  provider: ShownProvider,
  setup: AccountSetup,
): Step[] {
  const steps: Step[] = [];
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

interface SetupStepProps extends Pick<PendingSetupProps, 'setup' | 'onClose'> {
  readonly step: Step;
  readonly onDone: () => void;
}

function SetupStep(props: SetupStepProps): ReactNode {
  const step = props.step;
  const setup = props.setup;
  const onDone = props.onDone;
  const onClose = props.onClose;
  const press = usePress(step.operation, setup);
  const nixie = useNixieClient();
  const refresh = useAccountRefresh();
  const started = useRef(false);

  const change = useMutation({
    mutationFn: async () => {
      const action = await step.build((name, input) => runRead(nixie, name, input));

      if (action.operation !== step.operation) {
        throw new Error('The setting changed during setup.');
      }

      return runOperation(press, action.input);
    },
    onSuccess: onDone,
    onSettled: refresh,
  });

  useEffect(() => {
    if (!started.current) {
      started.current = true;

      change.mutate();
    }
  }, [change]);

  return change.isError ? (
    <div className={pageStyles.stack}>
      <p role="alert">
        {setup.label} connected.{' '}
        {describePressError(`Could not finish “${step.label}”.`, change.error)}
      </p>
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          type="button"
          onClick={() => {
            change.mutate();
          }}
        >
          Try this step again
        </button>
        <button className={pageStyles.button} type="button" onClick={onClose}>
          Skip remaining steps
        </button>
      </div>
    </div>
  ) : (
    <>
      <p role="status">
        {setup.label} connected. {step.label}…
      </p>
      <PressWait press={press} />
    </>
  );
}

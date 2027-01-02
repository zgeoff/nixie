import { Dialog, Inline, Notice, Pressable, Stack } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { runRead } from '../../system/act/run-read.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ApprovalWait } from './approval-wait.tsx';
import { collectSetupSteps } from './collect-setup-steps.ts';
import { pickQuestionID } from './pick-question-id.ts';
import { SignInState } from './sign-in-state.tsx';
import type { AccountSetup, ShownConnection, ShownProvider } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';

interface SetupRunProps {
  readonly setup: AccountSetup;
  readonly provider: ShownProvider;
  readonly account: ShownConnection | undefined;

  // on the page, when left out
  readonly isInDialog?: boolean;

  // drops what is left to do
  readonly onClose: () => void;
  readonly onDone: () => void;
}

interface AskedStep {
  readonly label: string;
  readonly questionID: string;
}

// Makes the choices of a new account, one press after another, once its sign-in is done. It holds
// no secret, and the answer to Connect names the one account it changes.
export function SetupRun(props: SetupRunProps): ReactNode {
  const setup = props.setup;
  const account = props.account;
  const modules = useWebModules();
  const nixie = useNixieClient();
  const refresh = useAccountRefresh();
  const [steps] = useState(() => collectSetupSteps(modules, props.provider, setup));
  const [index, setIndex] = useState(0);
  const [asked, setAsked] = useState<readonly AskedStep[]>([]);
  const started = useRef(-1);
  const step = steps[index];
  const press = usePress(step?.operation ?? 'models.allow', setup);
  const isWaiting = setup.pending && account?.state !== 'connected';
  const isFailed = isWaiting && account?.signIn?.state === 'failed';

  const change = useMutation({
    mutationFn: async (next: NonNullable<typeof step>) => {
      const action = await next.build((name, input) => runRead(nixie, name, input));

      if (action.operation !== next.operation) {
        throw new Error('The setting changed during setup.');
      }

      return runOperation(press, action.input);
    },
    onSuccess: () => {
      setIndex(index + 1);
    },
    onError: (error, failed) => {
      const questionID = pickQuestionID(error);

      // A step that waits for an approval is out of this page's hands, so the next one goes on.
      if (questionID !== null) {
        setAsked([...asked, { label: failed.label, questionID }]);
        setIndex(index + 1);
      }
    },
    onSettled: refresh,
  });

  const mutate = change.mutate;
  const isOver = !isWaiting && step === undefined;
  const isDone = isOver && asked.length === 0;
  const onDone = props.onDone;

  useEffect(() => {
    if (!isWaiting && step !== undefined && started.current !== index) {
      started.current = index;

      mutate(step);
    }
  }, [index, isWaiting, mutate, step]);

  useEffect(() => {
    if (isDone) {
      onDone();
    }
  }, [isDone, onDone]);

  const hasFailed = change.isError && pickQuestionID(change.error) === null;

  const words = (
    <Stack gap="tight">
      {isWaiting ? (
        <>
          {props.isInDialog === true ? (
            <SignInState
              account={account}
              added={setup}
              isWaiting={isWaiting}
              provider={props.provider}
            />
          ) : null}
          <p role="status">
            {isFailed
              ? `${setup.label} is not connected, so nothing changed.`
              : `Waiting for the sign-in to ${setup.label}. Keep this page open, and nixie then saves what you chose.`}
          </p>
        </>
      ) : null}
      {asked.map((item) => (
        <ApprovalWait key={item.label} questionID={item.questionID}>
          {item.label}
        </ApprovalWait>
      ))}
      {!isWaiting && step !== undefined && !hasFailed ? (
        <p role="status">
          {setup.label} is connected. {step.label}…
        </p>
      ) : null}
      <PressWait press={press} />
      {hasFailed && step !== undefined ? (
        <PressError error={change.error}>
          {`${setup.label} is connected. Could not finish “${step.label}”.`}
        </PressError>
      ) : null}
    </Stack>
  );

  const buttons = (
    <>
      {hasFailed && step !== undefined ? (
        <Pressable
          kind="sky"
          label="Try this step again"
          onClick={() => {
            mutate(step);
          }}
          size="medium"
        />
      ) : null}
      <Pressable
        disabled={change.isPending && press.openSheet === null}
        kind="plain"
        label={isWaiting || isOver ? 'Close' : 'Skip the rest'}
        onClick={props.onClose}
        size="medium"
      />
    </>
  );

  return props.isInDialog === true ? (
    <Dialog
      footer={buttons}
      heading={`Set up ${setup.label}`}
      onDismiss={change.isPending && press.openSheet === null ? null : props.onClose}
      size="form"
    >
      {words}
    </Dialog>
  ) : (
    <Notice action={<Inline gap="tight">{buttons}</Inline>} tone={isWaiting ? 'sky' : 'plain'}>
      {words}
    </Notice>
  );
}

import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useThreadOrigin } from '../../system/subjects/use-thread-origin.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { pickField } from '../../system/utils/pick-field.ts';

type Trigger = OutputOf<'threads.list-waits'>[number];

export interface TriggerRowProps {
  readonly trigger: Trigger;
  readonly matches: boolean;
  readonly name: string;
  readonly wakes: string;
}

const nameStyle = css({
  textStyle: 'panelTitle',
  _phone: { textStyle: 'menuPlace' },
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
});

export function TriggerRow(props: TriggerRowProps): ReactNode {
  const trigger = props.trigger;
  const press = usePress('threads.stop-wait', trigger.triggerID);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('threads.list-waits');
  const [confirming, setConfirming] = useState(false);

  const stop = useMutation({
    mutationFn: () => runOperation(press, { triggerID: trigger.triggerID }),
    onSuccess: () => {
      setConfirming(false);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('threads.list-waits') }),
  });

  if (!props.matches && !confirming) {
    return null;
  }

  const name = props.name;

  const dismiss = () => {
    setConfirming(false);

    stop.reset();
  };

  return (
    <li aria-label={name} className={pageStyles.row}>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) auto',
          alignItems: 'center',
          gap: '2',
        })}
      >
        {name.length > 160 || name.split('\n').length > 3 ? (
          <Disclosure
            className={css({ flex: '1', minWidth: '0' })}
            label={<span className={css({ lineClamp: '2' })}>{name}</span>}
          >
            <p className={css({ whiteSpace: 'pre-wrap' })}>{name}</p>
          </Disclosure>
        ) : (
          <span className={nameStyle}>{name}</span>
        )}
        <ActionMenu
          label={`Trigger actions for ${name}`}
          items={[
            {
              label: 'Stop trigger',
              disabled: isCatchingUp || stop.isPending,
              onSelect: () => {
                setConfirming(true);
              },
            },
          ]}
        />
      </div>
      <TriggerFacts {...props} />
      {confirming ? (
        <ConfirmationDialog heading="Stop trigger?" onDismiss={stop.isPending ? null : dismiss}>
          <p className={nameStyle}>{name}</p>
          <p>This trigger won’t wake {props.wakes} again.</p>
          <PressWait press={press} />
          {stop.isError ? (
            <p role="alert">{describePressError('The trigger did not stop.', stop.error)}</p>
          ) : null}
          <ConfirmButtons
            cancelLabel="Keep trigger"
            confirmLabel={stop.isPending ? 'Stopping…' : 'Stop trigger'}
            disabled={isCatchingUp || stop.isPending}
            pending={stop.isPending}
            onCancel={dismiss}
            onConfirm={() => {
              stop.mutate();
            }}
          />
        </ConfirmationDialog>
      ) : null}
    </li>
  );
}

function TriggerFacts(props: TriggerRowProps): ReactNode {
  const trigger = props.trigger;
  const condition = trigger.waitsFor ?? trigger.on;
  const once = condition.startsWith('once on ');

  // The event description uses the owner's zone. Only collapse it when the device agrees.
  const sameTime =
    once &&
    trigger.nextAt !== null &&
    pickField(trigger.match, 'at') === trigger.nextAt &&
    condition.endsWith(`(${new Intl.DateTimeFormat().resolvedOptions().timeZone})`);

  return (
    <>
      {trigger.note === null || sameTime ? null : (
        <p>
          {once ? 'Scheduled' : 'Waits for'} {condition}
        </p>
      )}
      {trigger.canFire ? null : (
        <p
          className={css({
            textStyle: 'noteStrong',
            borderInlineStartWidth: '4px',
            borderColor: 'bright.pink',
            paddingInlineStart: '2',
          })}
        >
          {describeProblem(trigger.broken)}
        </p>
      )}
      {trigger.nextAt === null || (sameTime && trigger.note === null) ? null : (
        <p className={css({ textStyle: 'noteStrong' })}>
          Next <ShownTime atMs={trigger.nextAt} />
        </p>
      )}
      <p>
        {trigger.canFire ? 'Wakes' : 'For'} {props.wakes} in{' '}
        <TriggerThread threadID={trigger.threadID} />
      </p>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          columnGap: '4',
          rowGap: '1',
          color: 'text.muted',
          textStyle: 'note',
        })}
      >
        <span>
          Set by {trigger.setBy} on <ShownTime atMs={trigger.setAtMs} />
        </span>
        {trigger.lastWakeAtMs === null ? null : (
          <span>
            Wake time <ShownTime atMs={trigger.lastWakeAtMs} />
          </span>
        )}
        {trigger.windowMinutes > 0 ? (
          <span>At least {formatInterval(trigger.windowMinutes)} between wakes.</span>
        ) : null}
        {trigger.until === null ? null : (
          <span>
            Ends <ShownTime atMs={trigger.until} />
          </span>
        )}
      </div>
    </>
  );
}

function describeProblem(broken: Trigger['broken']): string {
  return match(broken)
    .with('match', () => 'nixie can no longer read this condition.')
    .with('source-gone', () => 'The event source is gone.')
    .with('refused', () => 'The event source refused this trigger.')
    .with('missed', () => 'The scheduled time has passed.')
    .with(null, () => 'This trigger can’t wake anyone right now.')
    .exhaustive();
}

interface TriggerThreadProps {
  readonly threadID: string;
}

function TriggerThread(props: TriggerThreadProps): ReactNode {
  const modules = useWebModules();
  const isMain = props.threadID === CONVERSATION_THREAD_ID;
  const source = isMain ? null : { threadID: props.threadID, atMs: null };
  const origin = useThreadOrigin(source).origin;

  if (isMain) {
    if (!modules.some((module) => module.name === 'conversation')) {
      return <>the main conversation</>;
    }

    return (
      <Link className={pageStyles.link} to="/">
        the main conversation
      </Link>
    );
  }

  const linkThread = modules.find((module) => module.linkThread !== undefined)?.linkThread;
  const to = origin?.to ?? linkThread?.(props.threadID);

  if (to === undefined) {
    return <>thread {props.threadID}</>;
  }

  return (
    <Link className={pageStyles.link} to={to}>
      {origin?.label ?? 'the thread'}
    </Link>
  );
}

function formatInterval(windowMinutes: number): string {
  const intervalMs = Math.round(windowMinutes * 60_000);
  const minutes = Math.floor(intervalMs / 60_000);
  const seconds = (intervalMs % 60_000) / 1000;
  const parts: string[] = [];

  if (minutes > 0) {
    parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
  }

  if (seconds > 0) {
    parts.push(`${seconds} ${seconds === 1 ? 'second' : 'seconds'}`);
  }

  return parts.join(' ');
}

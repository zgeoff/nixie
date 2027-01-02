import type { OutputOf } from '@heynixie/contract';
import { ActionMenu, ConfirmDialog, Notice, Row, RowToggle } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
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

// A long note shows two lines until you open it.
const nameStyles = css({
  whiteSpace: 'pre-wrap',
  '[aria-expanded=false] &': { lineClamp: '2' },
});

export function TriggerRow(props: TriggerRowProps): ReactNode {
  const trigger = props.trigger;
  const press = usePress('threads.stop-wait', trigger.triggerID);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('threads.list-waits');
  const [isConfirming, setConfirming] = useState(false);
  const [isOpen, setOpen] = useState(false);

  const readAgain = () =>
    queryClient.invalidateQueries({ queryKey: buildOperationKey('threads.list-waits') });

  const stop = useMutation({
    mutationFn: () => runOperation(press, { triggerID: trigger.triggerID }),
    onError: readAgain,
    onSuccess: async () => {
      await readAgain();

      // The dialog gives the focus back as it closes, so the row has to be gone by then.
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });

      setConfirming(false);
    },
  });

  if (!props.matches && !isConfirming) {
    return null;
  }

  const name = props.name;
  const isLong = name.length > 160 || name.split('\n').length > 3;
  const title = <span className={nameStyles}>{name}</span>;

  return (
    <Row
      aria-label={name}
      end={
        <ActionMenu
          items={[
            {
              label: 'Stop trigger',
              disabled: isCatchingUp || stop.isPending,
              onSelect: () => {
                setConfirming(true);
              },
            },
          ]}
          label={`Trigger actions for ${name}`}
        />
      }
      facts={<TriggerFacts {...props} />}
      title={
        isLong ? (
          <RowToggle isOpen={isOpen} onToggle={setOpen}>
            {title}
          </RowToggle>
        ) : (
          title
        )
      }
    >
      {trigger.canFire ? null : (
        <Notice tone={isLastingProblem(trigger.broken) ? 'pink' : 'yellow'}>
          {describeProblem(trigger)}
        </Notice>
      )}
      {isConfirming ? (
        <ConfirmDialog
          cancelLabel="Keep trigger"
          confirmLabel={stop.isPending ? 'Stopping…' : 'Stop trigger'}
          heading="Stop trigger?"
          isDisabled={isCatchingUp || stop.isPending}
          isPending={stop.isPending && press.openSheet === null}
          onCancel={() => {
            setConfirming(false);

            stop.reset();
          }}
          onConfirm={() => {
            stop.mutate();
          }}
          status={
            <>
              <PressWait press={press} />
              <PressError error={stop.error}>The trigger did not stop.</PressError>
            </>
          }
        >
          <p className={nameStyles}>{name}</p>
          <p>This trigger won’t wake {props.wakes} again.</p>
        </ConfirmDialog>
      ) : null}
    </Row>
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
      {trigger.nextAt === null || (sameTime && trigger.note === null) ? null : (
        <p>
          Next <ShownTime atMs={trigger.nextAt} />
        </p>
      )}
      <p>
        {trigger.canFire ? 'Wakes' : 'For'} {props.wakes} in{' '}
        <TriggerThread threadID={trigger.threadID} />
      </p>
      <p>
        <span>
          Set by {trigger.setBy} on <ShownTime atMs={trigger.setAtMs} />
        </span>
        {trigger.lastWakeAtMs === null ? null : (
          <span>
            {' · '}Wake time <ShownTime atMs={trigger.lastWakeAtMs} />
          </span>
        )}
        {trigger.until === null ? null : (
          <span>
            {' · '}Ends <ShownTime atMs={trigger.until} />
          </span>
        )}
      </p>
      {trigger.windowMinutes > 0 ? (
        <p>At least {formatInterval(trigger.windowMinutes)} between wakes.</p>
      ) : null}
    </>
  );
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

    return <InlineLink to="/">the main conversation</InlineLink>;
  }

  const linkThread = modules.find((module) => module.linkThread !== undefined)?.linkThread;
  const to = origin?.to ?? linkThread?.(props.threadID);

  if (to === undefined) {
    return <>another thread</>;
  }

  return <InlineLink to={to}>{origin?.label ?? 'another thread'}</InlineLink>;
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

// Whether the trigger stays broken until someone stops it. A source can come back by itself.
function isLastingProblem(broken: Trigger['broken']): boolean {
  return broken !== null && broken !== 'source-gone';
}

// With no reason recorded, it names each cause that can apply.
function describeProblem(trigger: Trigger): string {
  return match(trigger.broken)
    .with('match', () => 'nixie can no longer read this condition.')
    .with('source-gone', () => 'The feature that offers this trigger is off.')
    .with('refused', () => 'The thread refused its wake.')
    .with('missed', () => 'The scheduled time has passed.')
    .with(null, () =>
      trigger.until === null
        ? 'It can’t wake anyone. Its source is off, the work that set it was stopped, or no agent there can take it.'
        : 'It can’t wake anyone. Its source is off, the work that set it was stopped, no agent there can take it, or it ends before its next time.',
    )
    .exhaustive();
}

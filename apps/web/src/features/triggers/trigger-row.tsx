import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { pickField } from '../../system/utils/pick-field.ts';

type Trigger = OutputOf<'threads.list-waits'>[number];

export interface TriggerRowProps {
  readonly trigger: Trigger;
  readonly matches: boolean;
  readonly name: string;
  readonly wakes: string | null;
}

const nameStyle = css({
  textStyle: 'panelTitle',
  _phone: { textStyle: 'menuPlace' },
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
});

// One trigger. Whoever set it wrote its note, so the note shows as plain text. A stop takes one
// press, because you can ask for the trigger again.
export function TriggerRow(props: TriggerRowProps): ReactNode {
  const trigger = props.trigger;
  const press = usePress('threads.stop-wait', trigger.triggerID);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('threads.list-waits');

  const stop = useMutation({
    mutationFn: () => runOperation(press, { triggerID: trigger.triggerID }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('threads.list-waits') }),
  });

  // A search must not cancel an outstanding confirmation or hide its failure.
  if (!props.matches && !stop.isPending && !stop.isError) {
    return null;
  }

  const name = props.name;

  return (
    <li aria-label={name} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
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
        <Pressable
          kind="plain"
          size="small"
          label={stop.isPending ? 'Stopping…' : 'Stop'}
          disabled={isCatchingUp || stop.isPending}
          onClick={() => {
            stop.mutate();
          }}
        />
      </div>
      {trigger.on === null ? (
        <span className={pageStyles.muted}>Held · {trigger.heldReason}</span>
      ) : (
        <TriggerFacts wakes={props.wakes} trigger={trigger} />
      )}
      <PressWait press={press} />
      {stop.isError ? (
        <p role="alert">{describePressError('The trigger did not stop.', stop.error)}</p>
      ) : null}
    </li>
  );
}

type StandingTrigger = Extract<Trigger, { readonly on: string }>;

interface TriggerFactsProps {
  readonly trigger: StandingTrigger;
  readonly wakes: string | null;
}

// Where it belongs, whom it wakes, what it waits for, when it comes next and whether it can.
function TriggerFacts(props: TriggerFactsProps): ReactNode {
  const trigger = props.trigger;
  const condition = trigger.waitsFor ?? trigger.on;
  const once = condition.startsWith('once on ');

  // The event description uses the owner's zone. Only collapse it when the device agrees.
  const sameTime =
    once &&
    trigger.nextAt !== null &&
    pickField(trigger.match, 'at') === trigger.nextAt &&
    condition.endsWith(`(${new Intl.DateTimeFormat().resolvedOptions().timeZone})`);

  const prefix = once ? 'Scheduled' : 'Waits for';
  const timing = sameTime ? 'Once' : `${prefix} ${condition}`;

  return (
    <>
      <div className={pageStyles.actions}>
        <TriggerThread threadID={trigger.threadID} />
        <span className={pageStyles.muted}>
          Wakes {props.wakes} · set by {trigger.setBy}
        </span>
      </div>
      <div className={pageStyles.rowHeader}>
        <span className={css({ textStyle: 'listWords' })}>
          {trigger.note === null ? null : timing}
          {trigger.nextAt === null || (sameTime && trigger.note === null) ? null : (
            <>
              {trigger.note === null ? 'Next at ' : ' · next at '}
              <ShownTime atMs={trigger.nextAt} />
            </>
          )}
        </span>
        <span
          className={css({
            textStyle: 'chip',
            borderRadius: 'chip',
            paddingInline: '10px',
            paddingBlock: '4px',
            backgroundColor: trigger.canFire ? 'bright.sky' : 'bright.pink',
            overflowWrap: 'anywhere',
            color: 'text.onBright',
          })}
        >
          {describeState(trigger)}
        </span>
      </div>
      <Disclosure label="Timing details">
        <div className={css({ display: 'grid', gap: '2', textStyle: 'note' })}>
          <p>
            Set <ShownTime atMs={trigger.setAtMs} />
          </p>
          {trigger.lastWakeAtMs === null ? null : (
            <p>
              Wake time <ShownTime atMs={trigger.lastWakeAtMs} />
            </p>
          )}
          {trigger.windowMinutes > 0 ? (
            <p>At least {formatInterval(trigger.windowMinutes)} between wakes.</p>
          ) : null}
          {trigger.until === null ? null : (
            <p>
              Ends <ShownTime atMs={trigger.until} />
            </p>
          )}
        </div>
      </Disclosure>
    </>
  );
}

interface TriggerThreadProps {
  readonly threadID: string;
}

function TriggerThread(props: TriggerThreadProps): ReactNode {
  const modules = useWebModules();
  const linkThread = modules.find((module) => module.linkThread !== undefined)?.linkThread;

  if (props.threadID === CONVERSATION_THREAD_ID) {
    if (!modules.some((module) => module.name === 'conversation')) {
      return <span className={pageStyles.muted}>Main conversation</span>;
    }

    return (
      <Link className={pageStyles.sectionLink} to="/">
        Main conversation
      </Link>
    );
  }

  if (linkThread === undefined) {
    return <span className={pageStyles.muted}>Thread {props.threadID}</span>;
  }

  return (
    <Link className={pageStyles.sectionLink} to={linkThread(props.threadID)}>
      Open thread
    </Link>
  );
}

function describeState(trigger: StandingTrigger): string {
  if (trigger.canFire) {
    return 'Can fire';
  }

  return match(trigger.broken)
    .with('match', () => 'Cannot fire: nixie can no longer read what it waits for')
    .with('source-gone', () => 'Cannot fire: what it listens to is gone')
    .with('refused', () => 'Cannot fire: what it listens to refuses it')
    .with('missed', () => 'Cannot fire: its time passed')
    .with(null, () => 'Cannot fire now')
    .exhaustive();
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

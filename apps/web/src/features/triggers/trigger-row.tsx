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
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';

type Trigger = OutputOf<'threads.list-waits'>[number];

export interface TriggerRowProps {
  readonly trigger: Trigger;
  readonly agentNames: ReadonlyMap<string, string>;
}

const nameStyle = css({ textStyle: 'panelTitle', overflowWrap: 'anywhere' });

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

  const name =
    trigger.on === null
      ? 'A start from before the upgrade'
      : (trigger.note ?? trigger.waitsFor ?? trigger.on);

  return (
    <li aria-label={name} className={pageStyles.row}>
      <div className={css({ display: 'flex', gap: '12px', alignItems: 'start' })}>
        <div
          className={css({
            flex: '1',
            minWidth: '0',
            display: 'grid',
            gridTemplateColumns: 'minmax(0,1fr)',
            gap: '5px',
            '& > *': { maxWidth: 'full', minWidth: '0' },
            justifyItems: 'start',
          })}
        >
          <span className={nameStyle}>{name}</span>
          {trigger.on === null ? (
            <span className={pageStyles.muted}>Held · {trigger.heldReason}</span>
          ) : (
            <TriggerFacts agentNames={props.agentNames} trigger={trigger} />
          )}
        </div>
        <Pressable
          kind="plain"
          size="medium"
          label="Stop"
          disabled={isCatchingUp || stop.isPending}
          onClick={() => {
            stop.mutate();
          }}
        />
      </div>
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
  readonly agentNames: ReadonlyMap<string, string>;
}

// Where it belongs, whom it wakes, what it waits for, when it comes next and whether it can.
function TriggerFacts(props: TriggerFactsProps): ReactNode {
  const trigger = props.trigger;

  const wakes =
    trigger.agentID === null
      ? 'every agent in its thread'
      : (props.agentNames.get(trigger.agentID) ?? trigger.agentID);

  return (
    <>
      <TriggerThread threadID={trigger.threadID} />
      <span className={pageStyles.muted}>
        Wakes {wakes} · set by {trigger.setBy}
      </span>
      <span className={pageStyles.muted}>
        Waits for {trigger.waitsFor ?? trigger.on}
        {trigger.nextAt === null ? null : (
          <>
            {' '}
            · next at <ShownTime atMs={trigger.nextAt} />
          </>
        )}
      </span>
      <span
        className={css({
          textStyle: 'chip',
          borderRadius: 'chip',
          paddingInline: '10px',
          paddingBlock: '4px',
          backgroundColor: trigger.canFire ? 'bright.sky' : 'bright.yellow',
          color: 'text.onBright',
        })}
      >
        {describeState(trigger)}
      </span>
    </>
  );
}

interface TriggerThreadProps {
  readonly threadID: string;
}

function TriggerThread(props: TriggerThreadProps): ReactNode {
  const linkThread = useWebModules().find((module) => module.linkThread !== undefined)?.linkThread;

  if (props.threadID === CONVERSATION_THREAD_ID) {
    return (
      <Link className={pageStyles.link} to="/">
        Main conversation
      </Link>
    );
  }

  if (linkThread === undefined) {
    return <span className={pageStyles.muted}>Thread {props.threadID}</span>;
  }

  return (
    <Link className={pageStyles.link} to={linkThread(props.threadID)}>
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

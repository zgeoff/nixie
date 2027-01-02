import type { OutputOf } from '@heynixie/contract';
import { Badge, Row, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressLink } from '../links/press-link.ts';
import { ShownTime } from '../shell/shown-time.tsx';

export interface FailureRowProps {
  readonly entry: OutputOf<'kernel.status'>['failing'][number];
}

export function FailureRow(props: FailureRowProps): ReactNode {
  const entry = props.entry;
  const failure = describeFailure(entry);

  return (
    <Row
      end={
        entry.send === undefined ? undefined : (
          <PressLink
            arrow
            kind="plain"
            label="View action"
            search={{ action: entry.send.actionID }}
            size="small"
            to="/activity"
          />
        )
      }
      facts={
        <>
          {entry.times > 1 ? 'Since' : 'At'} <ShownTime atMs={entry.sinceMs} />
          {entry.times > 1 ? ` · ${entry.times} failures` : null}
        </>
      }
      mark={<Badge tone={failure.tone}>{failure.label}</Badge>}
      title={entry.send?.operation ?? entry.worker}
      titleLevel={2}
    >
      <Stack gap="tight">
        <p>{entry.reason}</p>
        {failure.detail === null ? null : <p>{failure.detail}</p>}
      </Stack>
    </Row>
  );
}

// Yellow settles by itself. Pink stays until you do something.
function describeFailure(entry: FailureRowProps['entry']) {
  if (entry.send !== undefined) {
    return {
      label: 'Waiting to send',
      detail: 'nixie will check your rules again.',
      tone: 'yellow',
    } as const;
  }

  if (entry.untilRestart === true) {
    return {
      label: 'Stopped',
      detail: 'Search misses anything newer until nixie restarts.',
      tone: 'pink',
    } as const;
  }

  if (entry.needsRebuild === true) {
    return {
      label: 'Incomplete',
      detail: 'nixie could not read part of this list. It rebuilds the list each time it starts.',
      tone: 'yellow',
    } as const;
  }

  if (entry.notRetried === true) {
    return { label: 'Failed', detail: 'nixie does not try it again.', tone: 'pink' } as const;
  }

  return { label: 'Retrying', detail: null, tone: 'yellow' } as const;
}

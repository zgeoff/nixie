import type { OutputOf } from '@heynixie/contract';
import { Dot, List, ListHeading, Note, Pressable, Row } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { use, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { InlineLink } from '../../../system/links/inline-link.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import type { ThreadAgent } from '../../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID } from '../../../system/types.ts';
import { LiveTurnsContext } from '../live-turns-context.ts';
import { buildThreadPath } from './build-thread-path.ts';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadList } from './use-thread-list.ts';
import { useThreadSummary } from './use-thread-summary.ts';

export function WorkingThreads(): ReactNode {
  const turns = use(LiveTurnsContext);
  const feed = useLiveFeed();
  const connected = useSyncExternalStore(feed.subscribeToConnection, feed.isConnected);

  if (!connected) {
    return <Note>Waiting for live updates…</Note>;
  }

  if (turns.size === 0) {
    return <Note>Nothing in progress.</Note>;
  }

  return <ActiveWork />;
}

function ActiveWork(): ReactNode {
  const turns = use(LiveTurnsContext);
  const [expanded, setExpanded] = useState(false);
  const section = useRef<HTMLElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const [readingOrder, setReadingOrder] = useState<ReadonlyMap<InboxID, number> | null>(null);
  const recent = useThreadList('', 'recent');
  const names = useThreadAgents().agents ?? [];

  // A live update may remove the focused row or the last need for the disclosure.
  useLayoutEffect(() => {
    const previous = focused.current;

    if (
      previous !== null &&
      !previous.isConnected &&
      previous.ownerDocument.activeElement === previous.ownerDocument.body
    ) {
      focused.current = null;

      const links = section.current?.querySelectorAll('a');

      links?.item(links.length - 1)?.focus();
    }
  });

  const subjects = new Map(
    [...recent.rows.values()].flatMap((thread) =>
      thread.participants.map((member) => [member.inboxID, thread] as const),
    ),
  );

  // Keep links in place while the keyboard is inside this list. Otherwise put running
  // agents before those waiting for a model.
  const ordered = [...turns].toSorted((left, right) => {
    if (readingOrder !== null) {
      return (
        (readingOrder.get(left[0]) ?? readingOrder.size) -
        (readingOrder.get(right[0]) ?? readingOrder.size)
      );
    }

    return Number(left[1].retryWait !== null) - Number(right[1].retryWait !== null);
  });

  const shown = expanded ? ordered : ordered.slice(0, 2);

  return (
    <section
      aria-label="Working on"
      ref={section}
      onFocus={(event) => {
        focused.current = event.target;

        if (readingOrder === null) {
          setReadingOrder(new Map(ordered.map(([id], index) => [id, index])));
        }
      }}
      onBlur={(event) => {
        if (event.target.isConnected && !event.currentTarget.contains(event.relatedTarget)) {
          focused.current = null;

          setReadingOrder(null);
        }
      }}
    >
      <ListHeading level={3} size="label" title="Working on" />
      <List density="compact">
        {shown.map(([id, turn]) => (
          <WorkingLine
            key={id}
            id={id}
            waiting={turn.retryWait !== null}
            line={turn.workingLine}
            agents={names}
            isLoading={recent.threads.isPending}
            subject={subjects.get(id)}
          />
        ))}
      </List>
      {turns.size > 2 ? (
        <Pressable
          kind="plain"
          size="small"
          aria-expanded={expanded}
          label={expanded ? 'Show less' : 'Show all work'}
          onClick={() => {
            setExpanded(!expanded);
          }}
        />
      ) : null}
    </section>
  );
}

const twoLines = css({ lineClamp: '2' });

interface WorkingLineProps {
  readonly id: InboxID;
  readonly waiting: boolean;
  readonly line: string | null | undefined;
  readonly agents: readonly ThreadAgent[];
  readonly isLoading: boolean;
  readonly subject: OutputOf<'conversation.read-thread'>['thread'] | undefined;
}

function WorkingLine(props: WorkingLineProps): ReactNode {
  const home = props.id === CONVERSATION_THREAD_ID;
  const older = useThreadSummary(props.id, !props.isLoading && props.subject === undefined);
  const thread = props.subject ?? older.data;
  const member = thread?.participants.find((item) => item.inboxID === props.id);
  const agent = props.agents.find((item) => item.agentID === member?.agentID);
  const path = thread === undefined ? '/threads' : buildThreadPath(thread.threadID);
  const subject = home ? 'Conversation' : (thread?.subject ?? 'Other thread');
  const activityID = useId();
  const activity = props.waiting ? 'Waiting for the model' : (props.line ?? 'Working…');

  return (
    <Row
      facts={
        <span className={twoLines} id={activityID} title={activity}>
          {agent?.name !== null && agent?.name !== undefined && agent.name !== '' ? (
            <strong>{agent.name} · </strong>
          ) : null}
          {activity}
        </span>
      }
      lead={<Dot tone={props.waiting ? 'yellow' : 'sky'} />}
      linkArea="row"
      title={
        <InlineLink aria-describedby={activityID} title={subject} to={home ? '/' : path}>
          <span className={twoLines}>{subject}</span>
        </InlineLink>
      }
      titleLevel={4}
    />
  );
}

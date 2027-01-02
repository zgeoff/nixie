import { List, Loading, Pressable, ReadFailure, Row } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { InlineLink } from '../../../system/links/inline-link.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { ThreadID } from '../types.ts';
import { buildThreadPath } from './build-thread-path.ts';
import { sidebarLinkStyles } from './sidebar-link-styles.ts';
import { ThreadPin } from './thread-pin.tsx';
import type { ThreadRead } from './types.ts';
import type { useThreadPins } from './use-thread-pins.ts';
import { useThreadSummary } from './use-thread-summary.ts';

interface ThreadRowsProps {
  readonly label: string;
  readonly rows: ReadonlyMap<ThreadID, ThreadRead['thread']>;
  readonly pins: ReturnType<typeof useThreadPins>;

  // the names of the agents, or nothing in the sidebar, which shows subjects alone
  readonly names?: ReadonlyMap<string, string>;
  readonly ids?: readonly ThreadID[];

  // why the main conversation shows no title, or an old one
  readonly homeProblem?: ReactNode;
}

// A pin outside the loaded pages needs a separate read. Only read another batch when asked.
const pinBatch = 10;

export function ThreadRows(props: ThreadRowsProps): ReactNode {
  const [limit, setLimit] = useState(pinBatch);
  const ids = props.ids ?? props.pins.ids.slice(0, limit);

  const pinned = new Set(props.pins.ids);

  return (
    <>
      <List aria-label={props.label}>
        {ids.map((threadID) => {
          const thread = props.rows.get(threadID);

          const item = {
            threadID,
            isPinned: pinned.has(threadID),
            names: props.names,
            onChange: props.pins.updatePin,
          };

          return thread === undefined && threadID !== CONVERSATION_THREAD_ID ? (
            <OlderPin key={threadID} {...item} />
          ) : (
            <ThreadRow
              key={threadID}
              {...item}
              problem={threadID === CONVERSATION_THREAD_ID && props.homeProblem}
              thread={thread}
            />
          );
        })}
      </List>
      {props.ids === undefined && props.pins.ids.length > limit ? (
        <Pressable
          kind="plain"
          label="Show more pins"
          onClick={() => {
            setLimit(limit + pinBatch);
          }}
          size="small"
        />
      ) : null}
    </>
  );
}

interface ThreadItemProps {
  readonly threadID: ThreadID;
  readonly names: ReadonlyMap<string, string> | undefined;
  readonly isPinned: boolean;
  readonly onChange: (threadID: ThreadID, isPinned: boolean) => void;
}

function OlderPin(props: ThreadItemProps): ReactNode {
  const pin = useThreadSummary(props.threadID);

  if (pin.data !== undefined) {
    return (
      <ThreadRow
        {...props}
        problem={
          pin.isError && (
            <ReadFailure
              isRetrying={pin.isFetching}
              onRetry={() => void pin.refetch()}
              size="inline"
            >
              The thread did not load.
            </ReadFailure>
          )
        }
        thread={pin.data}
      />
    );
  }

  return (
    <RowFrame
      isSidebar={props.names === undefined}
      pin={
        pin.isError && (
          <ThreadPin
            isPinned
            onChange={props.onChange}
            subject="Unavailable thread"
            threadID={props.threadID}
          />
        )
      }
      title={
        <div>
          {pin.isError ? (
            <ReadFailure
              isRetrying={pin.isFetching}
              onRetry={() => void pin.refetch()}
              size="inline"
            >
              Unavailable thread
            </ReadFailure>
          ) : (
            <Loading>Loading…</Loading>
          )}
        </div>
      }
    />
  );
}

interface ThreadRowProps extends ThreadItemProps {
  readonly thread: ThreadRead['thread'] | undefined;

  // why the row may be out of date
  readonly problem?: ReactNode;
}

function ThreadRow(props: ThreadRowProps): ReactNode {
  const description = useId();
  const names = props.names;
  const subject = props.thread?.subject ?? 'Conversation';
  const to = buildThreadPath(props.threadID);

  const participants = (names === undefined ? [] : (props.thread?.participants ?? []))
    .map((member) => [names?.get(member.agentID) ?? 'Agent', member.model ?? []].flat().join(' · '))
    .join(', ');

  return (
    <RowFrame
      facts={participants !== '' && <span id={description}>{participants}</span>}
      isSidebar={names === undefined}
      pin={
        props.threadID !== CONVERSATION_THREAD_ID && (
          <ThreadPin
            isPinned={props.isPinned}
            onChange={props.onChange}
            subject={subject}
            threadID={props.threadID}
          />
        )
      }
      problem={props.problem}
      title={
        names === undefined ? (
          <Link
            activeOptions={{ exact: true, includeSearch: false }}
            className={sidebarLinkStyles}
            title={subject}
            to={to}
          >
            <span className={css({ lineClamp: '2' })}>{subject}</span>
          </Link>
        ) : (
          <InlineLink aria-describedby={participants === '' ? undefined : description} to={to}>
            {subject}
          </InlineLink>
        )
      }
    />
  );
}

const sidebarRow = css({
  alignItems: 'center',
  borderRadius: 'xl',
  display: 'flex',
  minWidth: '0',
  _hover: { backgroundColor: 'bg.slip' },
  flexWrap: 'wrap',

  // the list clips what goes past its edge, such as the ring round the pin
  paddingInlineEnd: '6px',
  '& > div:first-child': { flex: '1', paddingInline: '3' },
  '&:has(a[aria-current=page])': { backgroundColor: 'bg.slip' },
  '@media (hover: hover) and (pointer: fine)': {
    '&:not(:hover):not(:focus-within) button[aria-pressed=false]': { opacity: '0' },
  },
});

interface RowFrameProps {
  readonly isSidebar: boolean;
  readonly title: ReactNode;
  readonly facts?: ReactNode;
  readonly pin: ReactNode;
  readonly problem?: ReactNode;
}

const problemStyles = css({ flexBasis: 'full', paddingBottom: '2', paddingInline: '3' });

function RowFrame(props: RowFrameProps): ReactNode {
  return props.isSidebar ? (
    <li className={sidebarRow}>
      {props.title}
      {props.pin}
      {Boolean(props.problem) && <div className={problemStyles}>{props.problem}</div>}
    </li>
  ) : (
    <Row end={props.pin} facts={props.facts} linkArea="row" title={props.title}>
      {props.problem}
    </Row>
  );
}

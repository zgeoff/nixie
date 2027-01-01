import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css, cx } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { ThreadID } from '../types.ts';
import { buildThreadPath } from './build-thread-path.ts';
import { ThreadParticipants } from './thread-participants.tsx';
import { ThreadPin } from './thread-pin.tsx';
import type { ThreadRead } from './types.ts';
import type { useThreadPins } from './use-thread-pins.ts';
import { useThreadSummary } from './use-thread-summary.ts';

interface ThreadRowsProps {
  readonly label: string;
  readonly rows: ReadonlyMap<ThreadID, ThreadRead['thread']>;
  readonly pins: ReturnType<typeof useThreadPins>;
  readonly names?: ReadonlyMap<string, string>;
  readonly ids?: readonly ThreadID[];
}

// A pin outside the loaded pages needs a separate read. Only read another batch when asked.
const pinBatch = 10;

export function ThreadRows(props: ThreadRowsProps): ReactNode {
  const [limit, setLimit] = useState(pinBatch);
  const ids = props.ids ?? props.pins.ids.slice(0, limit);

  const pinned = new Set(props.pins.ids);

  return (
    <>
      <ul aria-label={props.label} className={pageStyles.list}>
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
            <ThreadRow key={threadID} {...item} thread={thread} />
          );
        })}
      </ul>
      {props.ids === undefined && props.pins.ids.length > limit ? (
        <Pressable
          kind="plain"
          size="small"
          label="Show more pins"
          onClick={() => {
            setLimit(limit + pinBatch);
          }}
        />
      ) : null}
    </>
  );
}

interface RowProps {
  readonly threadID: ThreadID;
  readonly names: ReadonlyMap<string, string> | undefined;
  readonly isPinned: boolean;
  readonly onChange: (threadID: ThreadID, isPinned: boolean) => void;
}

const row = css({
  display: 'flex',
  alignItems: 'center',
  minWidth: '0',
  gap: '1',
  _hover: { backgroundColor: 'surface' },
  '&:has(a[aria-current=page])': { backgroundColor: 'bg.slip' },
});

const information = css({
  borderRadius: 'xl',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  gap: '1',
  minHeight: '11',
  minWidth: '0',
  paddingInline: '3',
  paddingBlock: '2',
  flex: '1',
  color: 'text',
  overflowWrap: 'anywhere',
  _focusVisible: { outline: '2px solid', outlineOffset: '-2px', outlineColor: 'border.focus' },
});

function OlderPin(props: RowProps): ReactNode {
  const pin = useThreadSummary(props.threadID);

  if (pin.data !== undefined) {
    return <ThreadRow {...props} thread={pin.data} />;
  }

  if (!pin.isError) {
    return (
      <li className={row}>
        <span className={information} role="status">
          Loading…
        </span>
      </li>
    );
  }

  return (
    <li className={row}>
      <div className={information}>
        <span className={pageStyles.muted}>Unavailable thread</span>
        <button type="button" className={pageStyles.button} onClick={() => void pin.refetch()}>
          Try again
        </button>
      </div>
      <ThreadPin
        threadID={props.threadID}
        subject="Unavailable thread"
        isPinned
        onChange={props.onChange}
      />
    </li>
  );
}

const compactRow = css({
  borderRadius: 'xl',
  '@media (hover: hover) and (pointer: fine)': {
    '&:not(:hover):not(:focus-within) button[aria-pressed=false]': { opacity: '0' },
  },
});

const fullSubject = css({ textStyle: 'panelTitle', _phone: { textStyle: 'menuPlace' } });

const shortSubject = css({
  lineClamp: '2',
  textStyle: 'listWords',
  'a[aria-current=page] > &': { textStyle: 'menuPlace' },
});

interface ThreadRowProps extends RowProps {
  readonly thread: ThreadRead['thread'] | undefined;
}

function ThreadRow(props: ThreadRowProps): ReactNode {
  const description = useId();
  const compact = props.names === undefined;
  const subject = props.thread?.subject ?? 'Conversation';
  const home = props.threadID === CONVERSATION_THREAD_ID;

  return (
    <li
      className={cx(
        row,
        compact && compactRow,
        !compact && home && css({ '& > a': { marginRight: { base: '10', _touch: '12' } } }),
        !compact &&
          css({
            paddingBlock: '1',
            paddingRight: '2',
            '@media (min-width: 60rem)': {
              '& > a': {
                display: 'grid',
                alignItems: 'center',
                gap: '4',
                gridTemplateColumns: 'minmax(0,1fr) minmax(0, 28%)',
              },
              '& > a > span:only-child': { gridColumn: '1 / -1' },
              '& > a > span + span': { textAlign: 'end' },
            },
            '& + li': { borderTopWidth: '1px', borderColor: 'border.hairline' },
          }),
      )}
    >
      <Link
        className={information}
        to={buildThreadPath(props.threadID)}
        activeOptions={{ exact: true }}
        title={subject}
        aria-label={subject}
        aria-describedby={
          compact || (props.thread?.participants.length ?? 0) === 0 ? undefined : description
        }
      >
        <span className={compact ? shortSubject : fullSubject}>{subject}</span>
        {props.names === undefined || props.thread === undefined ? null : (
          <ThreadParticipants
            id={description}
            names={props.names}
            participants={props.thread.participants}
          />
        )}
      </Link>
      {home ? null : (
        <ThreadPin
          threadID={props.threadID}
          subject={subject}
          isPinned={props.isPinned}
          onChange={props.onChange}
        />
      )}
    </li>
  );
}

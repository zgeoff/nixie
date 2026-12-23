import { css, cva } from '@heynixie/styled-system';
import type { ReactNode, RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ListHeading } from '../../components/list-heading/list-heading.tsx';
import { MemoryRow } from '../../components/memory-row/memory-row.tsx';
import { TextAction } from '../../components/text-action/text-action.tsx';
import { TopicList } from '../../components/topic-list/topic-list.tsx';
import type { Memory } from '../../components/types.ts';
import type { Listed } from './collect-listed.ts';
import { formatDate, formatMonth } from './format-day.ts';
import type { RememberedMemory } from './types.ts';

const pageStyles = css({
  _phone: { display: 'block', marginTop: '18' },
  alignItems: 'start',
  display: 'grid',
  gridTemplateColumns: '[260px 840px]',
  marginTop: '24',
});

const putAwayStyles = css({
  color: 'text.muted',
  marginTop: '[27px]',
  textStyle: 'listDetail',
});

const narrowStyles = css({ paddingTop: '10' });
const resultsStyles = css({ _phone: { paddingTop: '0' }, paddingTop: '[5.5px]' });

const rowsStyles = css({
  _phone: { marginTop: '8' },
  marginTop: '[11.5px]',
  paddingBottom: '[140px]',
});

const rowStyles = cva({
  base: { borderTopStyle: 'solid', borderTopWidth: '[1px]' },
  variants: {
    look: {
      afterOpened: { borderTopColor: '[transparent]' },
      closed: { borderTopColor: 'border.hairline' },

      // set out past the rows on each side, with room below for its slip
      opened: {
        _phone: {
          marginBottom: '18',
          marginLeft: '[-10px]',
          marginRight: '[-2px]',
          paddingTop: '7',
        },
        borderTopColor: '[transparent]',
        marginBottom: '22',
        marginLeft: '[-20px]',
        marginRight: '[-8px]',
        paddingTop: '[5px]',
      },
    },
  },
});

const nothingStyles = css({ color: 'text.muted', marginTop: '14', textStyle: 'listWords' });
const ROWS_AT_ONCE = 60;

interface MemoryResultsProps {
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly isPhone: boolean;
  readonly isPicking: boolean;
  readonly listed: Listed;
  readonly onBack?: () => void;
  readonly onNarrow: (topic: string) => void;
  readonly onOpen: (id: string) => void;
  readonly onPick: (ids: readonly string[]) => void;
  readonly onPicking: (isPicking: boolean) => void;
  readonly openID: string | null;
  readonly order: string;
  readonly pickedIDs: ReadonlySet<string>;
  readonly renderOpened: (memory: Memory, remembered: RememberedMemory) => ReactNode;
}

// A list of memories, beside the topics that narrow it. A phone keeps the topics behind a press, and
// the tick boxes too.
export function MemoryResults(props: MemoryResultsProps) {
  const isPhone = props.isPhone;
  const isPicking = props.isPicking;
  const listed = props.listed;
  const openID = props.openID;
  const pickedIDs = props.pickedIDs;
  const [isNarrowing, setIsNarrowing] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const lastOpenRef = useRef(openID);
  const count = listed.memories.length;
  const hasTicks = !isPhone || isPicking;

  // the focus goes back to the row a memory closed into
  useEffect(() => {
    const last = lastOpenRef.current;

    lastOpenRef.current = openID;

    if (openID === null && last !== null) {
      listRef.current?.querySelector<HTMLButtonElement>(`[data-memory="${last}"] button`)?.focus();
    }
  }, [openID]);

  const pickOne = (id: string, isPicked: boolean) => {
    const others = [...pickedIDs].filter((picked) => picked !== id);
    const next = isPicked ? [...others, id] : others;

    props.onPick(next);
  };

  const topics = (
    <TopicList
      onSelect={(topic) => {
        setIsNarrowing(false);

        props.onNarrow(topic);
      }}
      selectedID={listed.selectedID}
      topics={listed.topics}
      {...(!isPhone && props.onBack !== undefined && { onBack: props.onBack })}
    />
  );

  const pickAll = count > 0 && (
    <TextAction
      onClick={() => {
        const next = pickedIDs.size > 0 ? [] : listed.memories.map((memory) => memory.id);

        props.onPick(next);
      }}
      size={isPhone ? 'detail' : 'medium'}
    >
      {pickedIDs.size > 0 ? 'Pick none' : `Pick all ${count}`}
    </TextAction>
  );

  const pickOnPhone = isPicking ? (
    <>
      {pickAll}
      <TextAction
        onClick={() => {
          props.onPicking(false);
        }}
        size="detail"
      >
        Done
      </TextAction>
    </>
  ) : (
    <>
      {count > 0 && (
        <TextAction
          onClick={() => {
            props.onPicking(true);
          }}
          size="detail"
        >
          Pick
        </TextAction>
      )}
      <TextAction
        aria-expanded={isNarrowing}
        onClick={() => {
          setIsNarrowing(!isNarrowing);
        }}
        size="detail"
      >
        Narrow
      </TextAction>
    </>
  );

  // a list too long to draw at once grows as the user nears its end
  const [shown, setShown] = useState({ count: ROWS_AT_ONCE, title: listed.title });

  if (shown.title !== listed.title) {
    setShown({ count: ROWS_AT_ONCE, title: listed.title });
  }

  const openPlace = listed.memories.findIndex((memory) => memory.id === openID);
  const rows = listed.memories.slice(0, Math.max(shown.count, openPlace + 1));

  return (
    <div className={pageStyles}>
      {!isPhone && (
        <div>
          {topics}
          {listed.putAwayCount > 0 && (
            <p className={putAwayStyles}>{formatPutAway(listed.putAwayCount)}</p>
          )}
        </div>
      )}
      <section aria-label={listed.title} className={resultsStyles}>
        {isPhone && props.onBack !== undefined && <BackToTopics onBack={props.onBack} />}
        <ListHeading
          detail={<span role="status">{isPhone ? count : `${count}, ${props.order}`}</span>}
          ref={props.headingRef}
          tabIndex={-1}
          title={listed.title}
        >
          {isPhone ? pickOnPhone : pickAll}
        </ListHeading>
        {isPhone && isNarrowing && <div className={narrowStyles}>{topics}</div>}
        {count === 0 && <p className={nothingStyles}>Nothing I remember fits that.</p>}
        <ul className={rowsStyles} ref={listRef}>
          {rows.map((remembered, place) => {
            const memory = buildShownMemory(remembered);
            const isOpened = remembered.id === openID;
            const isAfterOpened = place > 0 && place - 1 === openPlace;
            const closedLook = isAfterOpened ? 'afterOpened' : 'closed';
            const isPicked = pickedIDs.has(remembered.id);

            return (
              <li
                className={rowStyles({ look: isOpened ? 'opened' : closedLook })}
                data-memory={remembered.id}
                key={remembered.id}
              >
                {isOpened ? (
                  props.renderOpened(memory, remembered)
                ) : (
                  <MemoryRow
                    isPicked={isPicked}
                    memory={memory}
                    onOpen={() => {
                      if (isPicking) {
                        pickOne(remembered.id, !isPicked);
                      } else {
                        props.onOpen(remembered.id);
                      }
                    }}
                    {...(hasTicks && {
                      onPick: (next: boolean) => {
                        pickOne(remembered.id, next);
                      },
                    })}
                  />
                )}
              </li>
            );
          })}
          {rows.length < count && (
            <GrowMark
              key={rows.length}
              onNear={() => {
                setShown({ count: rows.length + ROWS_AT_ONCE, title: listed.title });
              }}
            />
          )}
        </ul>
      </section>
    </div>
  );
}

function formatPutAway(count: number): string {
  return count === 1 ? '1 more is put away' : `${count} more are put away`;
}

const backStyles = css({ marginBottom: '14' });

interface BackToTopicsProps {
  readonly onBack: () => void;
}

function BackToTopics(props: BackToTopicsProps) {
  return (
    <div className={backStyles}>
      <TextAction onClick={props.onBack} size="detail">
        All topics
      </TextAction>
    </div>
  );
}

function buildShownMemory(remembered: RememberedMemory): Memory {
  return {
    id: remembered.id,
    isKept: remembered.isKept,
    isPutAway: remembered.isPutAway,
    learnedIn: formatMonth(remembered.learnedAt),
    learnedOn: formatDate(remembered.learnedAt),
    source: remembered.source,
    text: remembered.text,
    ...(remembered.changedAt !== undefined && { changedOn: formatDate(remembered.changedAt) }),
    ...(remembered.quote !== undefined && { quote: remembered.quote }),
  };
}

interface GrowMarkProps {
  readonly onNear: () => void;
}

// an unseen end of the list, which asks for more rows as it comes near
function GrowMark(props: GrowMarkProps) {
  const markRef = useRef<HTMLLIElement>(null);
  const onNear = props.onNear;

  useEffect(() => {
    const mark = markRef.current;

    if (mark === null) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onNear();
        }
      },
      { root: mark.closest('[data-theme]'), rootMargin: '600px' },
    );

    observer.observe(mark);

    return () => {
      observer.disconnect();
    };
  }, [onNear]);

  return <li aria-hidden="true" ref={markRef} />;
}

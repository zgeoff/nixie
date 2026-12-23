import { css } from '@heynixie/styled-system';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { useRef, useState } from 'react';
import { ListHeading } from '../../components/list-heading/list-heading.tsx';
import { TextAction } from '../../components/text-action/text-action.tsx';
import { TopicList } from '../../components/topic-list/topic-list.tsx';
import type { Memory } from '../../components/types.ts';
import { ScrollArea } from '../scroll-area.tsx';
import { BackToTopics } from './back-to-topics.tsx';
import { MemoryList } from './memory-list.tsx';
import type { Day, Listed, RememberedMemory } from './types.ts';

const pageStyles = css({
  _phone: { display: 'flex', flexDirection: 'column', marginTop: '14' },
  display: 'grid',
  flex: '[1]',
  gridTemplateColumns: '[260px minmax(0, 1fr)]',
  gridTemplateRows: '[minmax(0, 1fr)]',
  marginTop: '24',
  minHeight: '[0]',
});

// ends its scroll bar short of the list beside it
const topicsStyles = css({
  display: 'flex',
  flexDirection: 'column',
  minHeight: '[0]',
  paddingRight: '[58px]',
});

const putAwayStyles = css({
  color: 'text.muted',
  marginTop: '[27px]',
  paddingBottom: '20',
  textStyle: 'listDetail',
});

const narrowStyles = css({
  display: 'flex',
  flexDirection: 'column',
  flexShrink: 0,
  maxHeight: '[55%]',
  paddingTop: '10',
});

const resultsStyles = css({
  _phone: { flex: '[1]', paddingTop: '0' },
  display: 'flex',
  flexDirection: 'column',
  minHeight: '[0]',
  minWidth: '[0]',
  paddingTop: '[5.5px]',
});

const headingStyles = css({
  _phone: { paddingBottom: '8' },
  alignItems: 'center',
  display: 'flex',
  paddingBottom: '[11.5px]',
});

const headingRowStyles = css({ flex: '[1]', minWidth: '[0]' });
const nothingStyles = css({ color: 'text.muted', marginBlock: '14', textStyle: 'listWords' });

// set out past the rows on each side, as an open memory is
const barStyles = css({
  _phone: { marginLeft: '[-10px]', marginRight: '[-2px]', paddingBottom: '20', paddingTop: '8' },
  marginLeft: '[-20px]',
  marginRight: '[-8px]',
  paddingBottom: '[28px]',
  paddingTop: '12',
});

interface MemoryResultsProps {
  readonly areaRef: RefObject<HTMLDivElement | null>;

  // what the user can do with those they picked
  readonly bar: ReactNode;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly isPhone: boolean;
  readonly isPicking: boolean;
  readonly isSearch: boolean;
  readonly listKey: string;
  readonly listed: Listed;
  readonly onBack: () => void;
  readonly onNarrow: (topic: string) => void;
  readonly onOpen: (id: string) => void;
  readonly onPick: (ids: readonly string[]) => void;
  readonly onPicking: (isPicking: boolean) => void;
  readonly onShowMore: () => void;
  readonly openID: string | null;
  readonly pickedIDs: ReadonlySet<string>;
  readonly renderOpened: (memory: Memory, remembered: RememberedMemory) => ReactNode;
  readonly shownCount: number;
  readonly startTop: number;
  readonly today: Day;
}

// A list of memories, beside the topics that narrow it. A phone keeps the topics behind a press, and
// the tick boxes too.
export function MemoryResults(props: MemoryResultsProps) {
  const isPhone = props.isPhone;
  const isPicking = props.isPicking;
  const listed = props.listed;
  const pickedIDs = props.pickedIDs;
  const [isNarrowing, setIsNarrowing] = useState(false);
  const narrowRef = useRef<HTMLButtonElement>(null);
  const count = listed.memories.length;
  const order = props.isSearch ? 'best match first' : 'newest first';

  const handleNarrowKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (isNarrowing && event.key === 'Escape') {
      setIsNarrowing(false);
      narrowRef.current?.focus();
    }
  };

  const pickOne = (id: string, isPicked: boolean) => {
    const others = [...pickedIDs].filter((picked) => picked !== id);
    const next = isPicked ? [...others, id] : others;

    props.onPick(next);
  };

  const topics = (
    <TopicList
      onSelect={(topic) => {
        setIsNarrowing(false);
        narrowRef.current?.focus();
        props.onNarrow(topic);
      }}
      selectedID={listed.selectedID}
      topics={listed.topics}
      {...(isPhone && { onKeyDown: handleNarrowKeyDown })}
      {...(!isPhone && !props.isSearch && { onBack: props.onBack })}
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
      {pickedIDs.size > 0 ? 'Pick none' : `Pick all ${count.toLocaleString('en-GB')}`}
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
        onKeyDown={handleNarrowKeyDown}
        ref={narrowRef}
        size="detail"
      >
        Narrow
      </TextAction>
    </>
  );

  const shownCount = count.toLocaleString('en-GB');

  return (
    <div className={pageStyles}>
      {!isPhone && (
        <div className={topicsStyles}>
          <ScrollArea label="Topics to narrow by">
            {topics}
            {listed.putAwayCount > 0 && (
              <p className={putAwayStyles}>{formatPutAway(listed.putAwayCount)}</p>
            )}
          </ScrollArea>
        </div>
      )}
      <div className={resultsStyles}>
        <div className={headingStyles}>
          {isPhone && !props.isSearch && <BackToTopics onBack={props.onBack} />}
          <div className={headingRowStyles}>
            <ListHeading
              detail={<span role="status">{isPhone ? shownCount : `${shownCount}, ${order}`}</span>}
              ref={props.headingRef}
              tabIndex={-1}
              title={listed.title}
            >
              {isPhone ? pickOnPhone : pickAll}
            </ListHeading>
          </div>
        </div>
        {isPhone && isNarrowing && (
          <div className={narrowStyles}>
            <ScrollArea label="Topics to narrow by">{topics}</ScrollArea>
          </div>
        )}
        {count === 0 ? (
          <p className={nothingStyles}>Nothing I remember fits that.</p>
        ) : (
          <MemoryList
            areaRef={props.areaRef}
            hasTicks={!isPhone || isPicking}
            headingRef={props.headingRef}
            isByMonth={!props.isSearch}
            isPicking={isPicking}
            key={props.listKey}
            memories={listed.memories}
            onOpen={props.onOpen}
            onPick={pickOne}
            onShowMore={props.onShowMore}
            openID={props.openID}
            pickedIDs={pickedIDs}
            renderOpened={props.renderOpened}
            shownCount={props.shownCount}
            startTop={props.startTop}
            title={listed.title}
            today={props.today}
          />
        )}
        {props.bar !== false && <div className={barStyles}>{props.bar}</div>}
      </div>
    </div>
  );
}

function formatPutAway(count: number): string {
  return count === 1 ? '1 more is put away' : `${count.toLocaleString('en-GB')} more are put away`;
}

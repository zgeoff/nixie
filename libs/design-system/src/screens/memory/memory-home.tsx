import { css } from '@heynixie/styled-system';
import type { ReactNode, RefObject } from 'react';
import { useState } from 'react';
import { ListHeading } from '../../components/list-heading/list-heading.tsx';
import { ListRow } from '../../components/list-row/list-row.tsx';
import { MemoryBlocks } from '../../components/memory-blocks/memory-blocks.tsx';
import { TextAction } from '../../components/text-action/text-action.tsx';
import { ScrollArea } from '../scroll-area.tsx';
import { collectGroup } from './collect-group.ts';
import { collectTopics } from './collect-topics.ts';
import { formatDay } from './format-day.ts';
import type { Day, MemoryGroup, MemoryPlace, RememberedMemory } from './types.ts';

const keptStyles = css({
  _phone: { paddingTop: '24' },
  paddingTop: '[32px]',
});

const blocksStyles = css({ _phone: { marginTop: '16' }, marginTop: '[19px]' });

const columnsStyles = css({
  _phone: {
    alignItems: 'stretch',
    display: 'flex',
    flexDirection: 'column',
    gap: '18',
    marginTop: '[23.5px]',
  },
  alignItems: 'start',
  columnGap: '[50px]',
  display: 'grid',
  gridTemplateColumns: '[minmax(0, 350fr) minmax(0, 380fr) minmax(0, 270fr)]',
  marginTop: '[37.5px]',
  paddingBottom: '[40px]',
});

const rowsStyles = css({ _phone: { marginTop: '8' }, marginTop: '10' });

const topicsStyles = css({
  _phone: { display: 'block' },
  alignItems: 'start',
  columnGap: '[30px]',
  display: 'grid',
  gridTemplateColumns: '[1fr 1fr]',
});

const lastColumnStyles = css({
  _phone: { gap: '18' },
  display: 'flex',
  flexDirection: 'column',
  gap: '[28px]',
});

// past these, a list ends in a row that shows the rest
const MOST_NEW = 9;
const MOST_NEW_PHONE = 4;
const MOST_TOPICS = 14;

// how many short names fit in what nixie reads before every reply
const MOST_KEPT = 39;

const worthALookNames = {
  ending: 'Ending this month',
  guesses: 'My own guesses',
  resting: 'Not used since October',
};

interface MemoryHomeProps {
  readonly areaRef: RefObject<HTMLDivElement | null>;
  readonly isPhone: boolean;
  readonly memories: readonly RememberedMemory[];
  readonly onGo: (place: MemoryPlace) => void;
  readonly onOpen: (place: MemoryPlace, id: string) => void;
  readonly startTop: number;
  readonly today: Day;
}

// The page before the user looks for anything. It stays the same size however much nixie knows.
export function MemoryHome(props: MemoryHomeProps) {
  const [isShowingTopics, setIsShowingTopics] = useState(false);
  const isPhone = props.isPhone;
  const memories = props.memories;
  const today = props.today;
  const known = memories.filter((memory) => !memory.isPutAway);
  const kept = collectGroup(memories, 'kept', today);
  const recent = collectGroup(memories, 'new', today);
  const topics = collectTopics(known);

  // when one list holds everything, the ways to narrow it have nothing to add
  const isSmall = known.length <= MOST_NEW;
  const first = isSmall ? known.filter((memory) => !memory.isKept) : recent;

  const openGroup = (group: MemoryGroup) => {
    props.onGo({ group, kind: 'group' });
  };

  const mostNew = isPhone && !isSmall ? MOST_NEW_PHONE : MOST_NEW;
  const isNewCut = first.length > mostNew;
  const shownNewCount = isNewCut && !isPhone ? mostNew - 1 : mostNew;
  const shownNew = first.slice(0, shownNewCount);
  const isTopicCut = topics.length > MOST_TOPICS && !isShowingTopics;
  const shownTopics = isTopicCut ? topics.slice(0, MOST_TOPICS - 1) : topics;

  const topicRows = shownTopics.map((topic) => (
    <li key={topic.id}>
      <ListRow
        detail={topic.count.toLocaleString('en-GB')}
        label={topic.name}
        onClick={() => {
          props.onGo({ kind: 'topic', topic: topic.id });
        }}
      />
    </li>
  ));

  if (isTopicCut) {
    topicRows.push(
      <li key="all topics">
        <ListRow
          detail={topics.length.toLocaleString('en-GB')}
          label="All topics"
          onClick={() => {
            setIsShowingTopics(true);
          }}
        />
      </li>,
    );
  }

  const half = Math.ceil(topicRows.length / 2);

  const worthALook = (['guesses', 'resting', 'ending'] as const).filter(
    (group) => collectGroup(memories, group, today).length > 0,
  );

  const putAwayCount = memories.length - known.length;

  return (
    <ScrollArea areaRef={props.areaRef} label="What I know" startTop={props.startTop}>
      {kept.length > 0 && (
        <section aria-labelledby="memory-kept" className={keptStyles}>
          <ListHeading id="memory-kept" title="Always on my mind">
            {isPhone ? (
              <TextAction
                onClick={() => {
                  openGroup('kept');
                }}
                size="detail"
              >
                See all {kept.length}
              </TextAction>
            ) : (
              formatKeptNote(kept.length)
            )}
          </ListHeading>
          <div className={blocksStyles}>
            <MemoryBlocks
              maxRows={isPhone ? 3 : 2}
              memories={kept.map((memory) => ({ id: memory.id, name: memory.name ?? memory.text }))}
              onOpen={(id) => {
                props.onOpen({ group: 'kept', kind: 'group' }, id);
              }}
              {...(!isPhone && {
                onSeeAll: () => {
                  openGroup('kept');
                },
                roomLeft: Math.max(MOST_KEPT - kept.length, 0),
              })}
            />
          </div>
        </section>
      )}
      <div className={columnsStyles}>
        {first.length > 0 && (
          <Column
            action={
              isPhone && isNewCut ? (
                <TextAction
                  onClick={() => {
                    openGroup('new');
                  }}
                  size="detail"
                >
                  See all
                </TextAction>
              ) : undefined
            }
            count={first.length}
            title={isSmall ? 'What else I know' : 'New this week'}
          >
            <ul className={rowsStyles}>
              {shownNew.map((memory) => (
                <li key={memory.id}>
                  <ListRow
                    detail={formatDay(memory.learnedAt, today)}
                    label={memory.text}
                    onClick={() => {
                      // an old memory is in no group, so the topic is where to find it
                      const place: MemoryPlace = isSmall
                        ? { kind: 'topic', topic: memory.topic }
                        : { group: 'new', kind: 'group' };

                      props.onOpen(place, memory.id);
                    }}
                  />
                </li>
              ))}
              {isNewCut && !isPhone && (
                <li>
                  <ListRow
                    detail={first.length.toLocaleString('en-GB')}
                    label="See all"
                    onClick={() => {
                      openGroup('new');
                    }}
                  />
                </li>
              )}
            </ul>
          </Column>
        )}
        {!isSmall && (
          <Column count={topics.length} title="By topic">
            <div className={topicsStyles}>
              <ul className={rowsStyles}>{topicRows.slice(0, half)}</ul>
              <ul className={rowsStyles}>{topicRows.slice(half)}</ul>
            </div>
          </Column>
        )}
        {(!isSmall || putAwayCount > 0) && (
          <div className={lastColumnStyles}>
            {!isSmall && worthALook.length > 0 && (
              <Column title="Worth a look">
                <ul className={rowsStyles}>
                  {worthALook.map((group) => (
                    <li key={group}>
                      <ListRow
                        detail={collectGroup(memories, group, today).length.toLocaleString('en-GB')}
                        label={worthALookNames[group]}
                        onClick={() => {
                          openGroup(group);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </Column>
            )}
            <Column title="Out of the way">
              <ul className={rowsStyles}>
                {putAwayCount > 0 && (
                  <li>
                    <ListRow
                      detail={putAwayCount.toLocaleString('en-GB')}
                      label="Put away"
                      onClick={() => {
                        openGroup('putAway');
                      }}
                    />
                  </li>
                )}
                <li>
                  <ListRow icon="download" label="Save a copy of it all" />
                </li>
              </ul>
            </Column>
          </div>
        )}
      </div>
    </ScrollArea>
  );
}

function formatKeptNote(count: number): string {
  return count === 1
    ? 'I read this one before every reply'
    : `I read these ${count} before every reply`;
}

interface ColumnProps {
  readonly action?: ReactNode;
  readonly children: ReactNode;
  readonly count?: number;
  readonly title: string;
}

function Column(props: ColumnProps) {
  return (
    <section aria-label={props.title}>
      <ListHeading detail={props.count} title={props.title}>
        {props.action}
      </ListHeading>
      {props.children}
    </section>
  );
}

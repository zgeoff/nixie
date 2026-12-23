import { css, cva } from '@heynixie/styled-system';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { MemoryCard } from '../../components/memory-card/memory-card.tsx';
import { Pressable } from '../../components/pressable/pressable.tsx';
import { SearchField } from '../../components/search-field/search-field.tsx';
import { PageFrame } from '../page-frame.tsx';
import type { Device, Theme } from '../types.ts';
import { collectListed } from './collect-listed.ts';
import { MemoryBar } from './memory-bar.tsx';
import { MemoryHome } from './memory-home.tsx';
import { MemoryResults } from './memory-results.tsx';
import { rankMemories } from './rank-memories.ts';
import { ROWS_AT_ONCE } from './rows-at-once.ts';
import type { Day, MemoryPlace, RememberedMemory } from './types.ts';

const topStyles = css({ flexShrink: 0, position: 'relative' });
const menuStyles = css({ left: '[-4px]', position: 'absolute', top: '0' });

const titleStyles = cva({
  base: {
    _phone: { marginLeft: '[56px]', marginTop: '[1px]', textStyle: 'pageTitlePhone' },
    textStyle: 'pageTitle',
  },
  variants: { isSmall: { false: {}, true: { srOnly: true } } },
});

const leadStyles = css({ _phone: { display: 'none' }, marginTop: '7', textStyle: 'lead' });

// beside the menu button on a phone that shows a list, which leaves more of the screen for the rows
const searchStyles = cva({
  variants: {
    isSmall: {
      false: { _phone: { marginTop: '22' }, marginTop: '24' },
      true: { marginLeft: '[56px]' },
    },
  },
});

const HOME: MemoryPlace = { kind: 'home' };

// the day the invented memories are read on, a Tuesday
const TODAY: Day = '2026-11-10';

// how much of a list the user has asked for, and how far down it they are
interface ListView {
  readonly shownCount: number;
  readonly top: number;
}

const LIST_START: ListView = { shownCount: ROWS_AT_ONCE, top: 0 };

interface MemoryPageProps {
  readonly device: Device;
  readonly initialMemories: readonly RememberedMemory[];
  readonly initialPickedIDs?: readonly string[];
  readonly initialPlace?: MemoryPlace;
  readonly initialWords?: string;
  readonly theme: Theme;
}

export function MemoryPage(props: MemoryPageProps) {
  const [memories, setMemories] = useState(props.initialMemories);
  const [place, setPlace] = useState(props.initialPlace ?? HOME);
  const [words, setWords] = useState(props.initialWords ?? '');
  const [narrowedTo, setNarrowedTo] = useState('');
  const [openID, setOpenID] = useState<string | null>(null);
  const [pickedIDs, setPickedIDs] = useState<ReadonlySet<string>>(new Set(props.initialPickedIDs));
  const [isPicking, setIsPicking] = useState(false);
  const [undoIDs, setUndoIDs] = useState<readonly string[]>([]);
  const [view, setView] = useState(LIST_START);
  const [homeTop, setHomeTop] = useState(0);
  const [isShowingTopics, setIsShowingTopics] = useState(false);

  // where the user was when they started to search
  const [viewBeforeSearch, setViewBeforeSearch] = useState({ ...LIST_START, narrowedTo: '' });
  const areaRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isPhone = props.device === 'phone';

  // the field keeps up with the typing, and the list follows when it can
  const listedWords = useDeferredValue(words);
  const isSearch = listedWords.trim() !== '';
  const isHome = place.kind === 'home' && !isSearch;
  const knownCount = memories.filter((memory) => !memory.isPutAway).length;

  const listed = useMemo(
    () => collectListed({ memories, narrowedTo, place, today: TODAY, words: listedWords }),
    [memories, narrowedTo, place, listedWords],
  );

  const clearList = () => {
    setNarrowedTo('');
    setOpenID(null);
    setPickedIDs(new Set());
    setIsPicking(false);
    setUndoIDs([]);
    setView(LIST_START);
  };

  const readTop = () => areaRef.current?.scrollTop ?? 0;

  const goTo = (next: MemoryPlace) => {
    if (isHome) {
      setHomeTop(readTop());
    }

    clearList();
    setWords('');
    setPlace(next);
    setView({ shownCount: ROWS_AT_ONCE, top: next.kind === 'home' ? homeTop : 0 });
  };

  const showFound = (next: string) => {
    const wasSearch = words.trim() !== '';
    const willSearch = next.trim() !== '';

    if (wasSearch || willSearch) {
      clearList();
    }

    if (!wasSearch && willSearch) {
      setViewBeforeSearch({ narrowedTo, shownCount: view.shownCount, top: readTop() });

      if (place.kind === 'home') {
        setHomeTop(readTop());
      }
    }

    if (wasSearch && !willSearch) {
      setNarrowedTo(viewBeforeSearch.narrowedTo);
      setView(viewBeforeSearch);
    }

    setWords(next);
  };

  const lastPlaceRef = useRef(place);

  // Each new place takes the focus to its name, so the next Tab goes into it. Typing and closing a
  // memory leave the focus alone.
  useEffect(() => {
    const isNewPlace = lastPlaceRef.current !== place;

    lastPlaceRef.current = place;

    if (isNewPlace && words === '' && openID === null) {
      const heading = place.kind === 'home' ? titleRef.current : headingRef.current;

      heading?.focus({ preventScroll: true });
    }
  }, [openID, place, words]);

  const handlePick = (ids: readonly string[]) => {
    setPickedIDs(new Set(ids));
    setUndoIDs([]);
  };

  const changeMemories = (
    ids: readonly string[],
    change: Partial<Omit<RememberedMemory, 'id'>>,
  ) => {
    const changing = new Set(ids);

    setMemories((current) =>
      current.map((memory) => (changing.has(memory.id) ? { ...memory, ...change } : memory)),
    );
  };

  const leaveList = () => {
    setOpenID(null);
    setPickedIDs(new Set());
    setIsPicking(false);
    headingRef.current?.focus({ preventScroll: true });
  };

  const putAway = (ids: readonly string[]) => {
    changeMemories(ids, { isPutAway: true });
    leaveList();
    setUndoIDs(ids);
  };

  const bringBack = (ids: readonly string[]) => {
    changeMemories(ids, { isPutAway: false });
    leaveList();
    setUndoIDs([]);
  };

  const forget = (ids: readonly string[]) => {
    const forgotten = new Set(ids);

    setMemories((current) => current.filter((memory) => !forgotten.has(memory.id)));
    leaveList();
    setUndoIDs([]);
  };

  const isPutAwayList = place.kind === 'group' && place.group === 'putAway' && words === '';

  const bar = (pickedIDs.size > 0 || undoIDs.length > 0) && (
    <MemoryBar
      isPutAway={isPutAwayList}
      key={[...pickedIDs].join(' ')}
      onBringBack={bringBack}
      onForget={forget}
      onPutAway={putAway}
      pickedIDs={[...pickedIDs]}
      undoIDs={undoIDs}
    />
  );

  const isSmall = isPhone && !isHome;

  const top = (
    <div className={topStyles}>
      {isPhone && (
        <div className={menuStyles}>
          <Pressable aria-label="Menu" icon="menu" kind="plain" shape="round" size="menu" />
        </div>
      )}
      <h1 className={titleStyles({ isSmall })} ref={titleRef} tabIndex={-1}>
        Memory
      </h1>
      <p className={leadStyles}>
        I know {knownCount.toLocaleString('en-GB')} {knownCount === 1 ? 'thing' : 'things'}. Find
        one, or see what's new.
      </p>
      <div className={searchStyles({ isSmall })}>
        <SearchField
          label="Find a memory"
          onSearch={showFound}
          placeholder={formatPlaceholder(isPhone, isHome, knownCount)}
          words={words}
        />
      </div>
    </div>
  );

  return (
    <PageFrame device={props.device} place="memory" theme={props.theme} top={top}>
      {isHome ? (
        <MemoryHome
          areaRef={areaRef}
          isPhone={isPhone}
          isShowingTopics={isShowingTopics}
          memories={memories}
          onGo={goTo}
          onOpen={(next, id) => {
            goTo(next);
            setOpenID(id);
          }}
          onShowTopics={() => {
            setIsShowingTopics(true);
          }}
          startTop={view.top}
          today={TODAY}
        />
      ) : (
        <MemoryResults
          areaRef={areaRef}
          bar={bar}
          headingRef={headingRef}
          isPhone={isPhone}
          isPicking={isPicking}
          isSearch={isSearch}
          listKey={JSON.stringify([listedWords.trim(), place, narrowedTo])}
          listed={listed}
          onBack={() => {
            goTo(HOME);
          }}
          onNarrow={(topic) => {
            if (place.kind === 'topic' && !isSearch) {
              goTo({ kind: 'topic', topic });
            } else {
              clearList();
              setNarrowedTo(topic);
            }
          }}
          onOpen={(id) => {
            setUndoIDs([]);
            setOpenID(id);
          }}
          onPick={handlePick}
          onPicking={(next) => {
            handlePick([]);
            setOpenID(null);
            setIsPicking(next);
          }}
          onShowMore={() => {
            setView({ ...view, shownCount: view.shownCount + ROWS_AT_ONCE });
          }}
          openID={openID}
          pickedIDs={pickedIDs}
          renderOpened={(memory, remembered) => {
            const mention = remembered.mention;

            const relatedCount =
              mention === undefined
                ? 0
                : rankMemories(memories, mention.search).filter(
                    (found) => !found.isPutAway && found.id !== memory.id,
                  ).length;

            return (
              <MemoryCard
                memory={memory}
                onClose={() => {
                  setOpenID(null);
                }}
                onForget={() => {
                  forget([memory.id]);
                }}
                onKeep={(isKept) => {
                  changeMemories([memory.id], { isKept });
                }}
                onPutAway={(isPutAway) => {
                  if (isPutAway) {
                    putAway([memory.id]);
                  } else {
                    bringBack([memory.id]);
                  }
                }}
                onSave={(text) => {
                  changeMemories([memory.id], { changedAt: TODAY, text });
                  setOpenID(null);
                }}
                onSeeOrigin={() => {}}
                onSetEnd={() => {}}
                onShowRelated={() => {
                  showFound(mention?.search ?? '');
                  headingRef.current?.focus({ preventScroll: true });
                }}
                {...(mention !== undefined &&
                  relatedCount > 0 && {
                    related: { count: relatedCount, words: mention.words },
                  })}
              />
            );
          }}
          shownCount={view.shownCount}
          startTop={view.top}
          today={TODAY}
        />
      )}
    </PageFrame>
  );
}

function formatPlaceholder(isPhone: boolean, isHome: boolean, count: number): string {
  if (isPhone) {
    return `Find one of ${count.toLocaleString('en-GB')} memories`;
  }

  return isHome ? "Find a memory, such as the landlord's number" : 'Find a memory';
}

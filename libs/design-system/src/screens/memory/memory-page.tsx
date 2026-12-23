import { css, cx } from '@heynixie/styled-system';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { MemoryCard } from '../../components/memory-card/memory-card.tsx';
import type { MenuPlace } from '../../components/menu/menu.tsx';
import { Menu } from '../../components/menu/menu.tsx';
import { Pressable } from '../../components/pressable/pressable.tsx';
import { SearchField } from '../../components/search-field/search-field.tsx';
import { Wordmark } from '../../components/wordmark/wordmark.tsx';
import type { ScreenProps } from '../screen.tsx';
import { Screen } from '../screen.tsx';
import { collectListed } from './collect-listed.ts';
import { MemoryBar } from './memory-bar.tsx';
import { MemoryHome } from './memory-home.tsx';
import { MemoryResults } from './memory-results.tsx';
import { rankMemories } from './rank-memories.ts';
import type { Day, MemoryPlace, RememberedMemory } from './types.ts';

const atStyles = css({ position: 'absolute' });

const desktop = {
  bar: css({ bottom: '[38px]', left: '[540px]', width: '[868px]' }),
  main: css({ paddingLeft: '[300px]', paddingTop: '[34px]', width: '[1400px]' }),
  menu: css({ left: '[40px]', top: '[140px]' }),
  wordmark: css({ left: '[40px]', top: '[36px]' }),
};

const phone = {
  bar: css({ bottom: '20', left: '10', width: '[362px]' }),
  main: css({ paddingInline: '20', paddingTop: '[65px]' }),
  menu: css({ left: '16', top: '[64px]' }),
};

const titleStyles = css({
  _phone: { marginLeft: '[56px]', textStyle: 'pageTitlePhone' },
  textStyle: 'pageTitle',
});

const leadStyles = css({ _phone: { display: 'none' }, marginTop: '7', textStyle: 'lead' });
const searchStyles = css({ _phone: { marginTop: '22' }, marginTop: '24' });
const HOME: MemoryPlace = { kind: 'home' };

// the day the invented memories are read on, a Tuesday
const TODAY: Day = '2026-11-10';

interface MemoryPageProps {
  readonly device: ScreenProps['device'];
  readonly initialMemories: readonly RememberedMemory[];
  readonly initialPickedIDs?: readonly string[];
  readonly initialPlace?: MemoryPlace;
  readonly initialWords?: string;
  readonly theme: ScreenProps['theme'];
}

export function MemoryPage(props: MemoryPageProps) {
  const [menuPlace, setMenuPlace] = useState<MenuPlace>('memory');
  const [memories, setMemories] = useState(props.initialMemories);
  const [place, setPlace] = useState(props.initialPlace ?? HOME);
  const [words, setWords] = useState(props.initialWords ?? '');
  const [narrowedTo, setNarrowedTo] = useState('');
  const [openID, setOpenID] = useState<string | null>(null);
  const [pickedIDs, setPickedIDs] = useState<ReadonlySet<string>>(new Set(props.initialPickedIDs));
  const [isPicking, setIsPicking] = useState(false);
  const [undoIDs, setUndoIDs] = useState<readonly string[]>([]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isPhone = props.device === 'phone';

  // the field keeps up with the typing, and the list follows when it can
  const listedWords = useDeferredValue(words);
  const isHome = place.kind === 'home' && listedWords.trim() === '';
  const knownCount = memories.filter((memory) => !memory.isPutAway).length;

  const listed = useMemo(
    () => collectListed({ memories, narrowedTo, place, today: TODAY, words: listedWords }),
    [memories, narrowedTo, place, listedWords],
  );

  const showList = () => {
    setNarrowedTo('');
    setOpenID(null);
    setPickedIDs(new Set());
    setIsPicking(false);
    setUndoIDs([]);
  };

  const goTo = (next: MemoryPlace) => {
    showList();
    setWords('');
    setPlace(next);
    titleRef.current?.closest('[data-theme]')?.scrollTo({ top: 0 });
  };

  const showFound = (next: string) => {
    showList();
    setWords(next);
    setPlace(HOME);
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
  const barStyles = isPhone ? phone.bar : desktop.bar;

  const bar = (pickedIDs.size > 0 || undoIDs.length > 0) && (
    <div className={cx(atStyles, barStyles)}>
      <MemoryBar
        isPutAway={isPutAwayList}
        key={[...pickedIDs].join(' ')}
        onBringBack={bringBack}
        onForget={forget}
        onPutAway={putAway}
        pickedIDs={[...pickedIDs]}
        undoIDs={undoIDs}
      />
    </div>
  );

  const page = (
    <main className={isPhone ? phone.main : desktop.main}>
      <h1 className={titleStyles} ref={titleRef} tabIndex={-1}>
        Memory
      </h1>
      <p className={leadStyles}>
        I know {knownCount.toLocaleString('en-GB')} {knownCount === 1 ? 'thing' : 'things'}. Find
        one, or see what's new.
      </p>
      <div className={searchStyles}>
        <SearchField
          label="Find a memory"
          onSearch={showFound}
          placeholder={formatPlaceholder(isPhone, isHome, knownCount)}
          words={words}
        />
      </div>
      {isHome ? (
        <MemoryHome
          isPhone={isPhone}
          memories={memories}
          onGo={goTo}
          onOpen={(group, id) => {
            goTo({ group, kind: 'group' });
            setOpenID(id);
          }}
          today={TODAY}
        />
      ) : (
        <MemoryResults
          headingRef={headingRef}
          isPhone={isPhone}
          isPicking={isPicking}
          listed={listed}
          onNarrow={(topic) => {
            if (place.kind === 'topic') {
              goTo({ kind: 'topic', topic });
            } else {
              showList();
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
          openID={openID}
          order={words.trim() === '' ? 'newest first' : 'best match first'}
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
                }}
                {...(mention !== undefined &&
                  relatedCount > 0 && {
                    related: { count: relatedCount, words: mention.words },
                  })}
              />
            );
          }}
          {...(words.trim() === '' && {
            onBack: () => {
              goTo(HOME);
            },
          })}
        />
      )}
    </main>
  );

  return (
    <Screen device={props.device} over={bar} theme={props.theme}>
      {isPhone ? (
        <div className={cx(atStyles, phone.menu)}>
          <Pressable aria-label="Menu" icon="menu" kind="plain" shape="round" size="menu" />
        </div>
      ) : (
        <>
          <div className={cx(atStyles, desktop.wordmark)}>
            <Wordmark size="large" />
          </div>
          <div className={cx(atStyles, desktop.menu)}>
            <Menu onSelect={setMenuPlace} selected={menuPlace} />
          </div>
        </>
      )}
      {page}
    </Screen>
  );
}

function formatPlaceholder(isPhone: boolean, isHome: boolean, count: number): string {
  if (isPhone) {
    return `Find one of ${count.toLocaleString('en-GB')} memories`;
  }

  return isHome ? "Find a memory, such as the landlord's number" : 'Find a memory';
}

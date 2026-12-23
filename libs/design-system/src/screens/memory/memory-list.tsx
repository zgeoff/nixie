import { css, cva } from '@heynixie/styled-system';
import type { ReactNode, RefObject } from 'react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { MemoryRow } from '../../components/memory-row/memory-row.tsx';
import { Pressable } from '../../components/pressable/pressable.tsx';
import type { MemoryItem } from '../../components/types.ts';
import { ScrollArea } from '../scroll-area.tsx';
import { formatDate } from './format-date.ts';
import { formatMonthHeading } from './format-month-heading.ts';
import { formatMonth } from './format-month.ts';
import { ROWS_AT_ONCE } from './rows-at-once.ts';
import type { Day, RememberedMemory } from './types.ts';

// covers the rows that pass under it, and a card that leans out past them
const monthStyles = css({
  _phone: { marginInline: '[-20px]', paddingInline: '20', textStyle: 'listAction' },
  backgroundColor: 'bg.page',
  color: 'text.muted',
  marginInline: '[-24px]',
  paddingBlock: '8',
  paddingInline: '24',
  position: 'sticky',
  textStyle: 'listAction',
  top: '0',
  zIndex: 2,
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

const nothingStyles = css({ color: 'text.muted', marginBlock: '14', textStyle: 'listWords' });

const footStyles = css({
  alignItems: 'center',
  color: 'text.muted',
  display: 'flex',
  gap: '16',
  paddingBlock: '16',
  textStyle: 'listDetail',
});

interface MemoryListProps {
  readonly areaRef: RefObject<HTMLDivElement | null>;

  readonly hasTicks: boolean;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;

  // best match first has no months
  readonly isByMonth: boolean;
  readonly isPicking: boolean;
  readonly memories: readonly RememberedMemory[];
  readonly onOpen: (id: string) => void;
  readonly onPick: (id: string, isPicked: boolean) => void;
  readonly onShowMore: () => void;
  readonly openID: string | null;
  readonly pickedIDs: ReadonlySet<string>;
  readonly renderOpened: (memory: MemoryItem, remembered: RememberedMemory) => ReactNode;
  readonly shownCount: number;
  readonly startTop: number;
  readonly title: string;
  readonly today: Day;
}

export function MemoryList(props: MemoryListProps) {
  const areaRef = props.areaRef;
  const headingRef = props.headingRef;
  const isPicking = props.isPicking;
  const memories = props.memories;
  const openID = props.openID;
  const pickedIDs = props.pickedIDs;
  const shownCount = props.shownCount;
  const openPlace = memories.findIndex((memory) => memory.id === openID);
  const shownOpenID = openPlace === -1 ? null : openID;
  const rows = memories.slice(0, Math.max(shownCount, openPlace + 1));
  const leftCount = memories.length - rows.length;

  // where the list was when the user opened the row, and where in view the row was
  const openedAtRef = useRef<{ readonly rowTop: number; readonly top: number } | null>(null);
  const lastOpenRef = useRef(shownOpenID);

  // An open memory takes the focus with it when it closes. The focus goes to its row, or to the name
  // of the list when the change took the row away. A user who has moved on, such as to the search
  // box, keeps their place.
  useLayoutEffect(() => {
    const area = areaRef.current;
    const last = lastOpenRef.current;
    const row = findRow(area, shownOpenID ?? last);

    lastOpenRef.current = shownOpenID;

    if (shownOpenID === last && shownOpenID === null) {
      return;
    }

    const openedAt = openedAtRef.current;

    // a change took the row away
    if (area !== null && row === undefined && openedAt !== null) {
      area.scrollTop = openedAt.top;
    }

    if (area !== null && row !== undefined) {
      if (openedAt !== null) {
        area.scrollTop += readTop(area, row) - openedAt.rowTop;
      }

      if (openedAt === null || shownOpenID !== null) {
        row.scrollIntoView({ block: pickBlock(area, row) });
      }
    }

    if (shownOpenID === null && document.activeElement === document.body) {
      const next = row?.querySelector('button') ?? headingRef.current;

      next?.focus({ preventScroll: true });
    }
  }, [areaRef, headingRef, shownOpenID]);

  // The row with the focus stays in view when the list gets shorter, such as when a phone's keyboard
  // or the bar for what the user picked comes up under it.
  useEffect(() => {
    const area = areaRef.current;

    const observer = new ResizeObserver(() => {
      const row = document.activeElement?.closest<HTMLElement>('[data-memory]');

      if (area !== null && row !== null && row !== undefined) {
        row.scrollIntoView({ block: pickBlock(area, row) });
      }
    });

    if (area !== null) {
      observer.observe(area);
    }

    return () => {
      observer.disconnect();
    };
  }, [areaRef]);

  const nextPlaceRef = useRef<number | null>(null);

  // the first of the new rows takes the focus, so the next Tab goes on from there
  useEffect(() => {
    const items = areaRef.current?.querySelectorAll('[data-memory]');
    const next = nextPlaceRef.current === null ? undefined : items?.[nextPlaceRef.current];

    nextPlaceRef.current = null;
    next?.querySelector('button')?.focus({ preventScroll: true });
  }, [areaRef, shownCount]);

  const handleOpen = (id: string) => {
    const area = areaRef.current;
    const row = findRow(area, id);

    openedAtRef.current =
      area === null || row === undefined
        ? null
        : { rowTop: readTop(area, row), top: area.scrollTop };

    props.onOpen(id);
  };

  const renderRow = (remembered: RememberedMemory, place: number) => {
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
                props.onPick(remembered.id, !isPicked);
              } else {
                handleOpen(remembered.id);
              }
            }}
            {...(props.hasTicks && {
              onPick: (next: boolean) => {
                props.onPick(remembered.id, next);
              },
            })}
          />
        )}
      </li>
    );
  };

  const months = props.isByMonth ? collectMonths(memories, props.today) : [];

  return (
    <ScrollArea areaRef={areaRef} label={props.title} startTop={props.startTop}>
      {rows.length === 0 && <p className={nothingStyles}>Nothing I remember fits that.</p>}
      {months.length > 1 ? (
        months
          .filter((month) => month.start < rows.length)
          .map((month) => (
            <div key={month.name}>
              <h3 className={monthStyles}>{month.name}</h3>
              <ul>
                {rows
                  .slice(month.start, month.start + month.count)
                  .map((memory, index) => renderRow(memory, month.start + index))}
              </ul>
            </div>
          ))
      ) : (
        <ul>{rows.map((memory, place) => renderRow(memory, place))}</ul>
      )}
      {leftCount > 0 && (
        <div className={footStyles}>
          <Pressable
            kind="plain"
            label={`Show ${Math.min(ROWS_AT_ONCE, leftCount)} more`}
            onClick={() => {
              nextPlaceRef.current = rows.length;

              props.onShowMore();
            }}
            size="medium"
          />
          <p>{leftCount.toLocaleString('en-GB')} left</p>
        </div>
      )}
    </ScrollArea>
  );
}

function findRow(area: HTMLElement | null, id: string | null): HTMLElement | undefined {
  return [...(area?.querySelectorAll<HTMLElement>('[data-memory]') ?? [])].find(
    (row) => row.dataset['memory'] === id,
  );
}

function readTop(area: HTMLElement, row: HTMLElement): number {
  return row.getBoundingClientRect().top - area.getBoundingClientRect().top;
}

// a card too high for the list shows from its top, where the words are
function pickBlock(area: HTMLElement, row: HTMLElement): ScrollLogicalPosition {
  return row.offsetHeight > area.clientHeight - 84 ? 'start' : 'nearest';
}

function buildShownMemory(remembered: RememberedMemory): MemoryItem {
  return {
    id: remembered.id,
    isKept: remembered.isKept,
    isPutAway: remembered.isPutAway,
    learnedIn: formatMonth(remembered.learnedAt),
    learnedOn: formatDate(remembered.learnedAt),
    origin: remembered.origin,
    text: remembered.text,
    ...(remembered.changedAt !== undefined && { changedOn: formatDate(remembered.changedAt) }),
    ...(remembered.quote !== undefined && { quote: remembered.quote }),
  };
}

interface Month {
  readonly count: number;
  readonly name: string;

  // its first place in the list
  readonly start: number;
}

function collectMonths(memories: readonly RememberedMemory[], today: Day): Month[] {
  const names = memories.map((memory) => formatMonthHeading(memory.learnedAt, today));

  return [...new Set(names)].map((name) => {
    const start = names.indexOf(name);

    return { count: names.lastIndexOf(name) - start + 1, name, start };
  });
}

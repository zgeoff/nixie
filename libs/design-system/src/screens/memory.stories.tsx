import { Collapsible } from '@ark-ui/react/collapsible';
import { css, cx } from '@heynixie/styled-system';
import { useRef, useState } from 'react';
import { Key } from '../components/key/key.tsx';
import type { MenuPlace } from '../components/menu/menu.tsx';
import { Menu } from '../components/menu/menu.tsx';
import type { OpenMemoryProps } from '../components/open-memory/open-memory.tsx';
import { OpenMemory } from '../components/open-memory/open-memory.tsx';
import { Pressable } from '../components/pressable/pressable.tsx';
import { SearchField } from '../components/search-field/search-field.tsx';
import { collectMatchingMemories } from '../components/shelf/collect-matching-memories.ts';
import { Shelf } from '../components/shelf/shelf.tsx';
import { TextAction } from '../components/text-action/text-action.tsx';
import type { Memory } from '../components/types.ts';
import { Wordmark } from '../components/wordmark/wordmark.tsx';
import type { ScreenProps } from './screen.tsx';
import { Screen } from './screen.tsx';

const meta = { title: 'Screens / Memory' };

export default meta;

export function DesktopLight() {
  return <MemoryPage device="desktop" theme="light" />;
}

export function DesktopDark() {
  return <MemoryPage device="desktop" theme="dark" />;
}

export function PhoneLight() {
  return <MemoryPage device="phone" theme="light" />;
}

export function PhoneDark() {
  return <MemoryPage device="phone" theme="dark" />;
}

export function DesktopSearching() {
  return <MemoryPage device="desktop" searchedFor="thursday" theme="light" />;
}

interface ShelvedMemory extends Memory {
  readonly shelf: string;
}

const remembered: readonly ShelvedMemory[] = [
  {
    id: 'memory-1',
    isPinned: true,
    owner: 'user',
    shelf: 'You',
    source: 'You told me on 3 November',
    text: 'Penicillin gives you a rash, so nothing with it goes on a form or a script.',
    title: 'No penicillin',
    words: 'penicillin brings me out in a rash, so never that',
  },
  {
    id: 'memory-2',
    isPinned: false,
    owner: 'nixie',
    shelf: 'You',
    source: 'I worked it out from your calendar in March',
    text: 'You swim most mornings before work, so early meetings are a poor fit.',
    title: 'Swims before work',
    words: 'back from the pool, straight into the day',
  },
  {
    id: 'memory-3',
    isPinned: false,
    owner: 'user',
    shelf: 'You',
    source: 'You told me on 3 November',
    text: 'You want the window seat on any train or flight that lets you choose.',
    title: 'Window seat, always',
    words: 'always get me the window',
  },
  {
    id: 'memory-4',
    isPinned: false,
    owner: 'nixie',
    shelf: 'You',
    source: 'I worked it out from when you write to me',
    text: 'You tend to sort out plans over breakfast, so questions wait until then.',
    title: 'Plans things in the morning',
    words: "morning, let's sort the week out",
  },
  {
    id: 'memory-5',
    isPinned: false,
    owner: 'user',
    shelf: 'You',
    source: 'You told me on 3 November',
    text: 'Nobody should ring you before 9 in the morning.',
    title: 'Hates a phone call before 9',
    words: 'please no calls before nine',
  },
  {
    id: 'memory-6',
    isPinned: true,
    owner: 'user',
    shelf: 'Home',
    source: 'You told me on 3 November',
    text: 'The bins go out on Tuesday night, and recycling goes every second week.',
    title: 'Bin night is Tuesday',
    words: 'bins are tuesday, remind me',
  },
  {
    id: 'memory-7',
    isPinned: false,
    owner: 'user',
    shelf: 'Home',
    source: 'You told me on 3 November',
    text: 'The main tap for the water is under the kitchen sink, behind the cleaning things.',
    title: 'Water shuts off under the sink',
    words: 'the water tap is under the sink if anyone needs it',
  },
  {
    id: 'memory-8',
    isPinned: false,
    owner: 'nixie',
    shelf: 'Home',
    source: 'I worked it out from what you said on Monday',
    text: "There's no shower at home until the tiler finishes on Thursday evening.",
    title: "Bathroom's being retiled",
    until: 'True until Thursday evening.',
    words: "tiler's here all day thursday, so no bathroom",
  },
  {
    id: 'memory-9',
    isPinned: false,
    owner: 'user',
    shelf: 'Home',
    source: 'You told me on 3 November',
    text: 'The neighbour at number 14 holds a spare key to the front door.',
    title: "Spare key's with the neighbour",
    words: 'number 14 has our spare key now',
  },
  {
    id: 'memory-10',
    isPinned: true,
    owner: 'user',
    shelf: 'People',
    source: 'You told me on 3 November',
    text: "Your mum's birthday is on 4 May, and a card needs a week in the post.",
    title: "Mum's birthday is 4 May",
    words: 'mum turns another year older on the fourth of may',
  },
  {
    id: 'memory-11',
    isPinned: false,
    owner: 'nixie',
    shelf: 'People',
    source: 'I worked it out from your team messages',
    text: 'Your football game is seven a side, so it needs 14 players to go ahead.',
    title: 'Football is seven a side',
    words: "we're two short of fourteen again",
  },
  {
    id: 'memory-12',
    isPinned: false,
    owner: 'nixie',
    shelf: 'People',
    source: 'I worked it out from an appointment email',
    text: 'Your dentist is at the practice on Hale Street.',
    title: 'The dentist is on Hale Street',
    words: 'dentist again, the hale street one',
  },
  {
    id: 'memory-13',
    isPinned: false,
    owner: 'user',
    shelf: 'People',
    source: 'You told me on 3 November',
    text: "Your sister doesn't eat meat or fish, so book places that suit her.",
    title: 'Sister is vegetarian',
    words: 'my sister is vegetarian, keep that in mind',
  },
  {
    id: 'memory-14',
    isPinned: false,
    owner: 'nixie',
    shelf: 'Getting about',
    source: 'I worked it out from your messages on the way in',
    text: 'You usually get to work on the 96 tram.',
    title: 'Takes the 96 tram',
    words: 'on the 96, running a bit late',
  },
  {
    id: 'memory-15',
    isPinned: false,
    owner: 'user',
    shelf: 'Getting about',
    source: 'You told me on 3 November',
    text: "Bike's at the shop for new brakes until Thursday.",
    title: "Bike's in for new brakes",
    words: 'dropped the bike off for brakes',
  },
  {
    id: 'memory-16',
    isPinned: false,
    owner: 'nixie',
    shelf: 'Getting about',
    source: 'I worked it out from the routes you ask for',
    text: "You walk anywhere that's less than half an hour away on foot.",
    title: 'Walks if it takes under half an hour',
    words: "it's only twenty minutes, i'll walk",
  },
];

const shelfNames = ['You', 'Home', 'People', 'Getting about'];
const atStyles = css({ position: 'absolute' });

const desktop = {
  lead: css({ left: '[300px]', top: '[96px]' }),
  list: css({ left: '[292px]', paddingBottom: '[40px]', top: '[170px]', width: '[656px]' }),
  menu: css({ left: '[40px]', top: '[140px]' }),
  open: css({ left: '[1000px]', top: '[184px]' }),
  search: css({ left: '[1000px]', top: '[40px]', width: '[400px]' }),
  title: css({ left: '[300px]', top: '[34px]' }),
  wordmark: css({ left: '[40px]', top: '[36px]' }),
};

const phone = {
  head: css({ paddingInline: '20', paddingTop: '[146px]' }),
  list: css({ marginTop: '[28px]', paddingBottom: '[40px]' }),
  menu: css({ left: '16', top: '[80px]' }),
  search: css({ marginTop: '18', width: '[350px]' }),
  wordmark: css({ left: '[74px]', top: '[77px]' }),
};

const titleStyles = css({ _phone: { textStyle: 'pageTitlePhone' }, textStyle: 'pageTitle' });

const leadStyles = css({
  // two lines high, as the resting line is, so no search result moves what is below it
  _phone: {
    height: '[2lh]',
    marginTop: '6',
    overflow: 'hidden',
    overflowWrap: 'anywhere',
    textStyle: 'leadPhone',
    width: '[350px]',
  },
  textStyle: 'lead',
});

const shelvesStyles = css({
  _phone: { gap: '[28px]', paddingInline: '12' },
  display: 'flex',
  flexDirection: 'column',
  gap: '34',
});

const underStyles = css({
  _phone: { marginLeft: '20', width: '[350px]' },
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  marginLeft: '8',
  marginTop: '34',
  rowGap: '14',
  width: '[640px]',
});

const putAwayStyles = css({
  _phone: { width: 'full' },
  alignItems: 'center',
  color: 'text.muted',
  display: 'flex',
  gap: '14',
  textStyle: 'note',
});

// room for the block on the card's top edge and for its slip, which the opening part would clip
const openedStyles = css({
  paddingBottom: 'slipY',
  paddingLeft: '4',
  paddingRight: 'slipX',
  paddingTop: '18',
});

const collapseStyles = css({
  '&[data-state=closed]': { animation: '[collapse {durations.open} {easings.open}]' },
  '&[data-state=open]': { animation: '[expand {durations.open} {easings.open}]' },
  overflow: 'hidden',
});

interface MemoryPageProps {
  readonly device: ScreenProps['device'];
  readonly searchedFor?: string;
  readonly theme: ScreenProps['theme'];
}

function MemoryPage(props: MemoryPageProps) {
  const [place, setPlace] = useState<MenuPlace>('memory');
  const [memories, setMemories] = useState(remembered);
  const [openID, setOpenID] = useState<string | null>('memory-8');
  const [words, setWords] = useState(props.searchedFor ?? '');
  const [putAway, setPutAway] = useState(4);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isPhone = props.device === 'phone';
  const isSearching = words.trim() !== '';
  const matching = collectMatchingMemories(memories, words);
  const matchingIDs = isSearching ? matching.map((memory) => memory.id) : null;
  const opened = memories.find((memory) => memory.id === openID);

  const toggleOpened = (id: string) => {
    const next = id === openID ? null : id;

    setOpenID(next);
  };

  const removeMemory = (id: string) => {
    setMemories((current) => current.filter((memory) => memory.id !== id));
    setOpenID((current) => (current === id ? null : current));
    titleRef.current?.focus();
  };

  // each card answers for its own memory, so one still closing never acts on the one opened after it
  const buildAnswers = (id: string) => ({
    onForget: () => {
      removeMemory(id);
    },
    onPin: () => {
      setMemories((current) =>
        current.map((memory) =>
          memory.id === id ? { ...memory, isPinned: !memory.isPinned } : memory,
        ),
      );
    },
    onPutAway: () => {
      if (memories.some((memory) => memory.id === id)) {
        setPutAway(putAway + 1);
        removeMemory(id);
      }
    },
  });

  const title = (
    <h1 className={titleStyles} ref={titleRef} tabIndex={-1}>
      Memory
    </h1>
  );

  const foundWords = formatFound(matching.length, words.trim());

  const lead = (
    <p className={leadStyles} role="status">
      {isSearching
        ? foundWords
        : 'The yellow ones are always on my mind. The rest I look up when I need them.'}
    </p>
  );

  const search = (
    <SearchField defaultValue={words} label="Search what I remember" onSearch={setWords} />
  );

  const list = (
    <>
      <div className={shelvesStyles}>
        {shelfNames.map((name) => {
          const shelved = memories.filter((memory) => memory.shelf === name);
          const openedHere = shelved.find((memory) => memory.id === openID);

          return (
            <Shelf
              key={name}
              matchingIDs={matchingIDs}
              memories={shelved}
              name={name}
              onOpen={toggleOpened}
              openID={openID}
            >
              {isPhone && <OpenedBelow buildAnswers={buildAnswers} memory={openedHere} />}
            </Shelf>
          );
        })}
      </div>
      <div className={underStyles}>
        <div className={putAwayStyles}>
          <p>{putAway} put away</p>
          <TextAction size="note">See all</TextAction>
        </div>
        <Key />
      </div>
    </>
  );

  if (isPhone) {
    return (
      <Screen device="phone" theme={props.theme}>
        <div className={cx(atStyles, phone.menu)}>
          <Pressable aria-label="Menu" icon="menu" kind="plain" shape="round" size="menu" />
        </div>
        <div className={cx(atStyles, phone.wordmark)}>
          <Wordmark size="small" />
        </div>
        <div className={phone.head}>
          {title}
          {lead}
          <div className={phone.search}>{search}</div>
        </div>
        <div className={phone.list}>{list}</div>
      </Screen>
    );
  }

  return (
    <Screen device="desktop" theme={props.theme}>
      <div className={cx(atStyles, desktop.wordmark)}>
        <Wordmark size="large" />
      </div>
      <div className={cx(atStyles, desktop.menu)}>
        <Menu onSelect={setPlace} selected={place} />
      </div>
      <div className={cx(atStyles, desktop.title)}>{title}</div>
      <div className={cx(atStyles, desktop.lead)}>{lead}</div>
      <div className={cx(atStyles, desktop.search)}>{search}</div>
      <div className={cx(atStyles, desktop.list)}>{list}</div>
      {opened !== undefined && (
        <div className={cx(atStyles, desktop.open)}>
          <OpenMemory {...buildAnswers(opened.id)} key={opened.id} memory={opened} />
        </div>
      )}
    </Screen>
  );
}

const LONGEST_QUOTE = 24;

// the words of a long search are cut, so the line keeps its room and never wraps past it
function formatFound(count: number, words: string): string {
  const quoted =
    words.length > LONGEST_QUOTE ? `${words.slice(0, LONGEST_QUOTE).trimEnd()}…` : words;

  if (count === 0) {
    return `Nothing I remember mentions “${quoted}”`;
  }

  return count === 1 ? `1 memory mentions “${quoted}”` : `${count} memories mention “${quoted}”`;
}

interface OpenedBelowProps {
  readonly buildAnswers: (id: string) => Pick<OpenMemoryProps, 'onForget' | 'onPin' | 'onPutAway'>;
  readonly memory: Memory | undefined;
}

// on a phone the open memory comes below its own shelf, and pushes the later shelves down
function OpenedBelow(props: OpenedBelowProps) {
  // the last memory shown stays while the part closes over it
  const [shown, setShown] = useState(props.memory);

  if (props.memory !== undefined && props.memory !== shown) {
    setShown(props.memory);
  }

  return (
    <Collapsible.Root lazyMount open={props.memory !== undefined} unmountOnExit>
      <Collapsible.Content className={collapseStyles}>
        {shown !== undefined && (
          <div className={openedStyles}>
            <OpenMemory {...props.buildAnswers(shown.id)} key={shown.id} memory={shown} />
          </div>
        )}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

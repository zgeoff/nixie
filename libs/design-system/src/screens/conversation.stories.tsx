import { css, cx } from '@heynixie/styled-system';
import { useRef, useState } from 'react';
import { ApprovalBar } from '../components/approval-bar/approval-bar.tsx';
import { ApprovalCard } from '../components/approval-card/approval-card.tsx';
import { Ground } from '../components/ground/ground.tsx';
import { MessageBox } from '../components/message-box/message-box.tsx';
import { MessageBubble } from '../components/message-bubble/message-bubble.tsx';
import { Pressable } from '../components/pressable/pressable.tsx';
import { QueueLine } from '../components/queue-line/queue-line.tsx';
import { ReplySummary } from '../components/reply-summary/reply-summary.tsx';
import { Reply } from '../components/reply/reply.tsx';
import { StatusCard } from '../components/status-card/status-card.tsx';
import { StatusChip } from '../components/status-chip/status-chip.tsx';
import { Wordmark } from '../components/wordmark/wordmark.tsx';
import { Screen } from './screen.tsx';
import { ScrollArea } from './scroll-area.tsx';
import type { Theme } from './types.ts';

const meta = { title: 'Screens / Conversation' };

export default meta;

export function DesktopLight() {
  return <DesktopConversation theme="light" />;
}

export function DesktopDark() {
  return <DesktopConversation theme="dark" />;
}

export function PhoneLight() {
  return <PhoneConversation theme="light" />;
}

export function PhoneDark() {
  return <PhoneConversation theme="dark" />;
}

const atStyles = css({ position: 'absolute' });

// the message box and what waits on the user stay at the foot, however high the window is
const desktop = {
  bar: css({ bottom: '[93px]', left: '[min(362px, 100% - 1002px)]', zIndex: 2 }),
  box: css({ bottom: '[38px]', left: '[min(340px, 100% - 1024px)]', zIndex: 3 }),
  card: css({ left: '[min(1096px, 100% - 344px)]', top: '[76px]' }),
  column: css({
    bottom: '[244px]',
    display: 'flex',
    flexDirection: 'column',
    left: '[min(340px, 100% - 1024px)]',
    top: '0',
    width: '[676px]',
  }),
  ground: css({
    left: '[min(312px, 100% - 1052px)]',
    top: '[calc(100% - 39px)]',
    width: '[720px]',
  }),
  queue: css({
    left: '[min(382px, 100% - 982px)]',
    top: '[calc(100% - 202px)]',
    transitionDuration: 'settle',
    transitionProperty: '[opacity]',
    width: '[586px]',
  }),
  turn: css({ width: '[664px]' }),
  turns: css({
    display: 'flex',
    flexDirection: 'column',
    gap: '24',
    justifyContent: 'flex-end',
    minHeight: 'full',
  }),
};

// past the end of any conversation, so it opens on the last thing said
const NEWEST = 1_000_000;
const hiddenStyles = css({ opacity: '[0]' });

interface ConversationProps {
  readonly theme: Theme;
}

function DesktopConversation(props: ConversationProps) {
  const [isBarOpen, setIsBarOpen] = useState(false);
  const areaRef = useRef<HTMLDivElement>(null);

  return (
    <Screen device="desktop" place="conversation" theme={props.theme}>
      <div className={cx(atStyles, desktop.column)}>
        <ScrollArea areaRef={areaRef} label="Conversation" startTop={NEWEST}>
          <div className={desktop.turns}>
            <div className={desktop.turn}>
              <MessageBubble>morning! did the tiler ever get back to us</MessageBubble>
            </div>
            <Reply
              summary={
                <ReplySummary items={['action', 'action']} words="Moved 1 parcel, added 1 event" />
              }
            >
              <p>
                Morning. The tiler can do Thursday at 8, so the bathroom is out of use until the
                evening. It's in your calendar, and your parcel now goes to the corner shop, because
                nobody hears a doorbell over a tile saw.
              </p>
            </Reply>
            <div className={desktop.turn}>
              <MessageBubble>
                perfect. can you find me somewhere to shower on thursday after work
              </MessageBubble>
            </div>
            <Reply
              summary={
                <ReplySummary
                  items={['memory', 'memory', 'action']}
                  words="2 memories, 1 search, 9 seconds"
                />
              }
            >
              <p>
                The pool on Canning Street is open until 9, and a casual visit is $8.50 with showers
                included. Go before 6 and you'll miss squad training.
              </p>
              <p>I can hold a locker for you. It's free to cancel until noon on the day.</p>
            </Reply>
            <div className={desktop.turn}>
              <MessageBubble>ha, yes. and remind me to pack a towel</MessageBubble>
            </div>
            <Reply>
              <p>Towel's set for Wednesday at 9 pm, when you pack your bag anyway.</p>
            </Reply>
          </div>
        </ScrollArea>
      </div>
      <div className={cx(atStyles, desktop.card)}>
        <StatusCard
          onCall={() => {}}
          onFullView={() => {}}
          state="Comparing three grout colours"
          tasks={3}
        />
      </div>
      <div className={cx(atStyles, desktop.queue, isBarOpen && hiddenStyles)} inert={isBarOpen}>
        <QueueLine count={3} onSeeAll={() => {}} />
      </div>
      <div className={cx(atStyles, desktop.bar)}>
        <ApprovalBar
          job="For the bathroom job"
          onAlwaysAllow={() => {}}
          onApprove={() => {}}
          onDecline={() => {}}
          onDefer={() => {}}
          onEdit={() => {}}
          onOpenChange={setIsBarOpen}
          reason="It books a locker in your name, so I need your yes."
          title="Hold a locker at the pool, Thursday"
        />
      </div>
      <div className={cx(atStyles, desktop.box)}>
        <MessageBox onSend={() => {}} />
      </div>
      <div className={cx(atStyles, desktop.ground)}>
        <Ground />
      </div>
    </Screen>
  );
}

const phone = {
  box: css({ left: '16', top: '[calc(100% - 88px)]' }),
  card: css({ marginLeft: '[-4px]', marginTop: '10' }),
  chip: css({ left: '[213px]', top: '[85px]' }),
  column: css({
    bottom: '[84px]',
    display: 'flex',
    flexDirection: 'column',
    left: '20',
    top: '[150px]',
    width: '[350px]',
  }),
  ground: css({ left: '0', top: '[calc(100% - 31px)]', width: 'full' }),
  menu: css({ left: '16', top: '[80px]' }),
  queue: css({ marginLeft: '18', marginTop: '[26px]', width: '[327px]' }),
  turn: css({ width: '[346px]' }),
  turns: css({
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'flex-end',
    minHeight: 'full',
  }),
  words: css({ display: 'flex', flexDirection: 'column', gap: '20' }),
  wordmark: css({ left: '[74px]', top: '[77px]' }),
};

// the top 47 pixels stay empty, where a phone shows its clock and battery
function PhoneConversation(props: ConversationProps) {
  const areaRef = useRef<HTMLDivElement>(null);

  return (
    <Screen device="phone" place="conversation" theme={props.theme}>
      <div className={cx(atStyles, phone.menu)}>
        <Pressable aria-label="Menu" icon="menu" kind="plain" shape="round" size="menu" />
      </div>
      <div className={cx(atStyles, phone.wordmark)}>
        <Wordmark size="small" />
      </div>
      <div className={cx(atStyles, phone.chip)}>
        <StatusChip isWaiting state="Waiting on you" />
      </div>
      <div className={cx(atStyles, phone.column)}>
        <ScrollArea areaRef={areaRef} label="Conversation" startTop={NEWEST}>
          <div className={phone.turns}>
            <div className={phone.words}>
              <div className={phone.turn}>
                <MessageBubble>how's thursday looking</MessageBubble>
              </div>
              <Reply
                summary={
                  <ReplySummary items={['memory', 'file']} words="1 memory, 1 file, 6 seconds" />
                }
              >
                <p>
                  The tiler wants $180 to hold it. I checked that against the quote and it's the
                  same number, and it comes off the final bill.
                </p>
                <p>
                  The rest is ready: your parcel goes to the corner shop, and the water is off by
                  quarter to 8.
                </p>
              </Reply>
            </div>
            <div className={phone.queue}>
              <QueueLine count={2} onSeeAll={() => {}} />
            </div>
            <div className={phone.card}>
              <ApprovalCard
                onAlwaysAllow={() => {}}
                onApprove={() => {}}
                onDecline={() => {}}
                onDefer={() => {}}
                onEdit={() => {}}
                reason="It spends money, so I need your yes."
                title="Pay the tiler's deposit, $180"
              />
            </div>
          </div>
        </ScrollArea>
      </div>
      <div className={cx(atStyles, phone.box)}>
        <MessageBox onSend={() => {}} />
      </div>
      <div className={cx(atStyles, phone.ground)}>
        <Ground />
      </div>
    </Screen>
  );
}

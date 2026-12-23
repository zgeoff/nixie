import { css, cx } from '@heynixie/styled-system';
import { useState } from 'react';
import { ApprovalBar } from '../components/approval-bar/approval-bar.tsx';
import { ApprovalCard } from '../components/approval-card/approval-card.tsx';
import { Ground } from '../components/ground/ground.tsx';
import type { MenuPlace } from '../components/menu/menu.tsx';
import { Menu } from '../components/menu/menu.tsx';
import { MessageBox } from '../components/message-box/message-box.tsx';
import { Message } from '../components/message/message.tsx';
import { NixieCard } from '../components/nixie-card/nixie-card.tsx';
import { NixieChip } from '../components/nixie-chip/nixie-chip.tsx';
import { Pressable } from '../components/pressable/pressable.tsx';
import { QueueLine } from '../components/queue-line/queue-line.tsx';
import { Reply } from '../components/reply/reply.tsx';
import { Trace } from '../components/trace/trace.tsx';
import { Wordmark } from '../components/wordmark/wordmark.tsx';
import type { ScreenProps } from './screen.tsx';
import { Screen } from './screen.tsx';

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

const desktop = {
  bar: css({ bottom: '[93px]', left: '[362px]', zIndex: 2 }),
  box: css({ left: '[340px]', top: '[796px]', zIndex: 3 }),
  card: css({ left: '[1096px]', top: '[76px]' }),
  column: css({
    display: 'flex',
    flexDirection: 'column',
    gap: '24',
    height: '[656px]',
    justifyContent: 'flex-end',
    left: '[340px]',
    top: '0',
    width: '[676px]',
  }),
  ground: css({ left: '[312px]', top: '[861px]', width: '[720px]' }),
  menu: css({ left: '[40px]', top: '[140px]' }),
  queue: css({
    left: '[382px]',
    top: '[698px]',
    transitionDuration: 'settle',
    transitionProperty: '[opacity]',
    width: '[586px]',
  }),
  turn: css({ width: '[664px]' }),
  wordmark: css({ left: '[40px]', top: '[36px]' }),
};

const hiddenStyles = css({ opacity: '[0]' });

interface ConversationProps {
  readonly theme: ScreenProps['theme'];
}

function DesktopConversation(props: ConversationProps) {
  const [place, setPlace] = useState<MenuPlace>('conversation');
  const [isBarOpen, setIsBarOpen] = useState(false);

  return (
    <Screen device="desktop" theme={props.theme}>
      <div className={cx(atStyles, desktop.wordmark)}>
        <Wordmark size="large" />
      </div>
      <div className={cx(atStyles, desktop.menu)}>
        <Menu onSelect={setPlace} selected={place} />
      </div>
      <div className={cx(atStyles, desktop.column)}>
        <div className={desktop.turn}>
          <Message>morning! did the tiler ever get back to us</Message>
        </div>
        <Reply trace={<Trace items={['action', 'action']} words="Moved 1 parcel, added 1 event" />}>
          <p>
            Morning. The tiler can do Thursday at 8, so the bathroom is out of use until the
            evening. It's in your calendar, and your parcel now goes to the corner shop, because
            nobody hears a doorbell over a tile saw.
          </p>
        </Reply>
        <div className={desktop.turn}>
          <Message>perfect. can you find me somewhere to shower on thursday after work</Message>
        </div>
        <Reply
          trace={
            <Trace items={['memory', 'memory', 'action']} words="2 memories, 1 search, 9 seconds" />
          }
        >
          <p>
            The pool on Canning Street is open until 9, and a casual visit is $8.50 with showers
            included. Go before 6 and you'll miss squad training.
          </p>
          <p>I can hold a locker for you. It's free to cancel until noon on the day.</p>
        </Reply>
        <div className={desktop.turn}>
          <Message>ha, yes. and remind me to pack a towel</Message>
        </div>
        <Reply>
          <p>Towel's set for Wednesday at 9 pm, when you pack your bag anyway.</p>
        </Reply>
      </div>
      <div className={cx(atStyles, desktop.card)}>
        <NixieCard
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
  box: css({ left: '16', top: '[756px]' }),
  card: css({ left: '16', top: '[520px]' }),
  chip: css({ left: '[213px]', top: '[85px]' }),
  column: css({
    display: 'flex',
    flexDirection: 'column',
    gap: '20',
    height: '[316px]',
    justifyContent: 'flex-end',
    left: '20',
    top: '[150px]',
    width: '[350px]',
  }),
  ground: css({ left: '0', top: '[813px]', width: 'full' }),
  menu: css({ left: '16', top: '[80px]' }),
  queue: css({ left: '[38px]', top: '[492px]', width: '[327px]' }),
  turn: css({ width: '[346px]' }),
  wordmark: css({ left: '[74px]', top: '[77px]' }),
};

// the top 47 pixels stay empty, where a phone shows its clock and battery
function PhoneConversation(props: ConversationProps) {
  return (
    <Screen device="phone" theme={props.theme}>
      <div className={cx(atStyles, phone.menu)}>
        <Pressable aria-label="Menu" icon="menu" kind="plain" shape="round" size="menu" />
      </div>
      <div className={cx(atStyles, phone.wordmark)}>
        <Wordmark size="small" />
      </div>
      <div className={cx(atStyles, phone.chip)}>
        <NixieChip isWaiting state="Waiting on you" />
      </div>
      <div className={cx(atStyles, phone.column)}>
        <div className={phone.turn}>
          <Message>how's thursday looking</Message>
        </div>
        <Reply trace={<Trace items={['memory', 'file']} words="1 memory, 1 file, 6 seconds" />}>
          <p>
            The tiler wants $180 to hold it. I checked that against the quote and it's the same
            number, and it comes off the final bill.
          </p>
          <p>
            The rest is ready: your parcel goes to the corner shop, and the water is off by quarter
            to 8.
          </p>
        </Reply>
      </div>
      <div className={cx(atStyles, phone.queue)}>
        <QueueLine count={2} onSeeAll={() => {}} />
      </div>
      <div className={cx(atStyles, phone.card)}>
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
      <div className={cx(atStyles, phone.box)}>
        <MessageBox onSend={() => {}} />
      </div>
      <div className={cx(atStyles, phone.ground)}>
        <Ground />
      </div>
    </Screen>
  );
}

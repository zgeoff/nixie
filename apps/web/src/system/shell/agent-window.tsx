import { Dialog, MoreButton, PictureBlock, Pressable, SlippedCard } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useId, useRef, useState } from 'react';
import { PressLink } from '../links/press-link.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useWideWindow } from './use-wide-window.ts';

export function AgentWindow(): ReactNode {
  const desktop = useWideWindow();

  return <WorkWindow key={desktop ? 'popover' : 'dialog'} desktop={desktop} />;
}

interface WorkWindowProps {
  readonly desktop: boolean;
}

function WorkWindow(props: WorkWindowProps): ReactNode {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const popover = useRef<HTMLDivElement>(null);

  const close = (): void => {
    popover.current?.hidePopover();
    setVisible(false);
  };

  return (
    <>
      <MoreButton
        aria-expanded={visible}
        aria-haspopup="dialog"
        aria-label="Show what nixie is doing"
        className={css({ anchorName: '--live-work', minWidth: '52px' })}
        onClick={() => {
          if (!props.desktop) {
            setVisible(true);
          }
        }}
        popoverTarget={props.desktop ? id : undefined}
        title="Show what nixie is doing"
      >
        <Stack />
      </MoreButton>
      {props.desktop ? (
        <div
          id={id}
          ref={popover}
          role="dialog"
          aria-label="What nixie is doing"
          popover="auto"
          className={css({
            position: 'fixed',
            bottom: 'auto',
            insetInlineStart: 'auto',
            borderWidth: '0',
            top: 'token(sizes.appBar)',
            insetInlineEnd: '3',
            '@supports (position-anchor: --live-work)': {
              positionAnchor: '--live-work',
              top: 'min(calc(anchor(bottom) + 8px), 25dvh)',
              insetInlineEnd: 'clamp(12px, anchor(right), calc(100vw - 26rem - 12px))',
              maxHeight: 'calc(100dvh - anchor(bottom) - 16px)',
            },
            margin: '0',
            paddingRight: 'slipX',
            paddingBottom: 'slipY',
            width: 'min(26rem,92vw)',
            backgroundColor: 'transparent',
          })}
          onBeforeToggle={(event) => {
            setVisible(event.newState === 'open');
          }}
        >
          {visible ? <AgentPanel onClose={close} /> : null}
        </div>
      ) : null}
      {!props.desktop && visible ? (
        <Dialog
          footer={
            <>
              <PressLink
                arrow
                kind="plain"
                label="See all activity"
                onClick={close}
                size="medium"
                to="/activity"
              />
              <Pressable kind="plain" label="Close" onClick={close} size="medium" />
            </>
          }
          heading="What nixie is doing"
          onDismiss={close}
        >
          <Glances onLeave={close} />
        </Dialog>
      ) : null}
    </>
  );
}

const blocks = [
  { dark: { height: 11, y: 35 }, width: 62, x: 202, y: 33 },
  { dark: { height: 11, y: 22 }, width: 56, x: 210, y: 20 },
  {
    dark: { height: 11, transform: 'rotate(-4 203 9)', y: 9 },
    transform: 'rotate(-4 203 4)',
    width: 54,
    x: 203,
    y: 4,
  },
];

function Stack(): ReactNode {
  return (
    <svg aria-hidden="true" width="36" height="28" viewBox="199 0 70 48">
      {blocks.map((block) => (
        <PictureBlock {...block} border={2} height={14} key={block.y} radius={5} tone="sky" />
      ))}
    </svg>
  );
}

const card = css({
  display: 'flex',
  flexDirection: 'column',
  maxHeight: 'min(80dvh, calc(100dvh - {sizes.appBar} - 2rem))',
  '@media (max-height: 28rem)': {
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    '& > div': { overflowY: 'visible' },
  },
  color: 'text',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
});

const scroller = css({
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingInline: '4',
  scrollbarWidth: 'thin',
});

interface AgentPanelProps {
  readonly onClose: () => void;
}

function AgentPanel(props: AgentPanelProps): ReactNode {
  return (
    <SlippedCard variant="panel">
      <div className={card}>
        <div
          className={css({
            display: 'flex',
            flexShrink: '0',
            borderBottomWidth: '1px',
            borderColor: 'border.hairline',
            paddingInline: '4',
            paddingBlock: '3',
            gap: '2',
            alignItems: 'center',
            justifyContent: 'space-between',
            '& button': { flexShrink: '0' },
          })}
        >
          <h2
            className={css({
              textStyle: 'panelTitle',
              display: 'flex',
              gap: '3',
              alignItems: 'center',
            })}
          >
            <Stack />
            What nixie is doing
          </h2>
          <Pressable
            type="button"
            kind="plain"
            size="small"
            shape="round"
            icon="close"
            aria-label="Close what nixie is doing"
            onClick={props.onClose}
          />
        </div>
        <div className={scroller}>
          <Glances onLeave={props.onClose} />
        </div>
        <div
          className={css({
            display: 'flex',
            justifyContent: 'center',
            borderTopWidth: '1px',
            borderColor: 'border.hairline',
            paddingBlock: '3',
            paddingInline: '4',
          })}
        >
          <PressLink
            arrow
            kind="plain"
            label="See all activity"
            onClick={props.onClose}
            size="small"
            to="/activity"
          />
        </div>
      </div>
    </SlippedCard>
  );
}

const glances = css({
  '& > *': { paddingBlock: '3' },
  '& > * + *': { borderTopWidth: '1px', borderColor: 'border.hairline' },
  '& > section > div:has(> h3)': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '2',
    flexWrap: 'wrap',
    marginBottom: '2',
  },
  '& h3': { textStyle: 'menuPlace' },

  // the section's own line follows
  '& > section > ul > li:last-child': { borderBottomWidth: '0' },
});

interface GlancesProps {
  // told when you follow a link to another page
  readonly onLeave: () => void;
}

function Glances(props: GlancesProps): ReactNode {
  const modules = useWebModules().toSorted(
    (left, right) => (left.glanceOrder ?? 0) - (right.glanceOrder ?? 0),
  );

  return (
    <div
      className={glances}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) {
          props.onLeave();
        }
      }}
    >
      {modules.map((module) => (module.Glance ? <module.Glance key={module.name} /> : null))}
    </div>
  );
}

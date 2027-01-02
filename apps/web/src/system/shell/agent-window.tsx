import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { PictureBlock } from '../design/picture-block/picture-block.tsx';
import { Pressable } from '../design/pressable/pressable.tsx';
import { SlippedCard } from '../design/slipped-card/slipped-card.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pageStyles } from './page-styles.ts';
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
  const dialog = useRef<HTMLDialogElement>(null);

  const close = (): void => {
    popover.current?.hidePopover();
    dialog.current?.close();
    setVisible(false);
  };

  return (
    <>
      <button
        type="button"
        aria-label="Show what nixie is doing"
        title="Show what nixie is doing"
        aria-expanded={visible}
        aria-haspopup="dialog"
        popoverTarget={props.desktop ? id : undefined}
        className={css({
          cursor: 'pointer',
          padding: '2',
          anchorName: '--live-work',
          borderRadius: 'xl',
          _expanded: { backgroundColor: 'bg.slip' },
          _hover: { backgroundColor: 'surface' },
        })}
        onClick={() => {
          if (dialog.current) {
            setVisible(true);

            dialog.current.showModal();
          }
        }}
      >
        <Stack />
      </button>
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
      ) : (
        <dialog
          aria-label="What nixie is doing"
          ref={dialog}
          className={css({
            backgroundColor: 'transparent',
            paddingRight: 'slipX',
            paddingBottom: 'slipY',
            width: 'min(24rem,92vw)',
            margin: 'auto',
            maxHeight: '85dvh',
            _backdrop: { backgroundColor: 'scrim' },
          })}
          onClose={() => {
            setVisible(false);
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              close();
            }
          }}
        >
          {visible ? <AgentPanel onClose={close} /> : null}
        </dialog>
      )}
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

const content = css({
  paddingInline: '4',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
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
});

interface AgentPanelProps {
  readonly onClose: () => void;
}

function AgentPanel(props: AgentPanelProps): ReactNode {
  const modules = useWebModules().toSorted(
    (left, right) => (left.glanceOrder ?? 0) - (right.glanceOrder ?? 0),
  );

  return (
    <SlippedCard variant="panel">
      <div
        className={card}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a')) {
            props.onClose();
          }
        }}
      >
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
        <div className={content}>
          {modules.map((module) => (module.Glance ? <module.Glance key={module.name} /> : null))}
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
          <Link className={pageStyles.sectionLink} to="/activity">
            See all activity
          </Link>
        </div>
      </div>
    </SlippedCard>
  );
}

import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { css } from '../../styled-system/css';
import { PictureBlock } from '../design/picture-block/picture-block.tsx';
import { Pressable } from '../design/pressable/pressable.tsx';
import { SlippedCard } from '../design/slipped-card/slipped-card.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';

const card = css({
  maxHeight: 'min(80dvh, calc(100dvh - 10rem))',
  color: 'text',
  padding: '4',
  borderRadius: '2xl',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
  overflowY: 'auto',
  scrollbarWidth: 'thin',
  '& > section': { borderTopWidth: '1px', borderColor: 'border', marginTop: '3', paddingTop: '3' },
  '& h3': { color: 'textMuted', fontSize: 'sm', fontWeight: 'medium', marginBottom: '1' },
});

const wide = '(min-width: 80rem)';

export function useAgentWindow(inConversation: boolean) {
  const [hidden, setHidden] = useState(false);
  const [opened, setOpened] = useState(false);
  const desktop = useSyncExternalStore(subscribeWidth, readWidth);
  const alongside = desktop && inConversation;
  const visible = alongside ? !hidden : opened;

  return {
    alongside,
    visible,
    setVisible: (value: boolean) => {
      if (alongside) {
        setHidden(!value);
        setOpened(false);
      } else {
        setOpened(value);
      }
    },
  };
}

interface AgentButtonProps {
  readonly onOpen: () => void;
}

export function AgentButton(props: AgentButtonProps): ReactNode {
  return (
    <button
      type="button"
      aria-label="Show what nixie is doing"
      title="Show what nixie is doing"
      className={css({
        cursor: 'pointer',
        padding: '2',
        borderRadius: 'xl',
        _hover: { backgroundColor: 'surface' },
      })}
      onClick={props.onOpen}
    >
      <Stack />
    </button>
  );
}

export function AgentWindow(props: ReturnType<typeof useAgentWindow>): ReactNode {
  const modules = useWebModules();
  const alongside = props.alongside;
  const setVisible = props.setVisible;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!alongside) {
      dialog.current?.showModal();
    }
  }, [alongside]);

  const panel = (
    <SlippedCard variant="panel">
      <div className={card}>
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '3',
          })}
        >
          <h2
            className={css({
              textStyle: 'cardName',
              display: 'flex',
              gap: '3',
              alignItems: 'center',
            })}
          >
            <Stack />
            nixie
          </h2>
          <Pressable
            type="button"
            kind="plain"
            size="small"
            shape="round"
            icon="close"
            aria-label="Close what nixie is doing"
            onClick={() => {
              setVisible(false);
            }}
          />
        </div>
        {modules.map((module) => (module.Glance ? <module.Glance key={module.name} /> : null))}
        <Link className={css({ display: 'block', paddingTop: '3', color: 'link' })} to="/activity">
          See all activity →
        </Link>
      </div>
    </SlippedCard>
  );

  if (alongside) {
    return (
      <aside
        aria-label="What nixie is doing"
        className={css({
          width: 'var(--agent-panel-width)',
          display: 'flex',
          flexDirection: 'column',
          paddingRight: '5',
          paddingBlock: '4',
          minHeight: '0',
          overflowY: 'auto',
          flexShrink: '0',
        })}
      >
        {panel}
      </aside>
    );
  }

  return (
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
        if (
          event.target === event.currentTarget ||
          (event.target instanceof Element && event.target.closest('a'))
        ) {
          setVisible(false);
        }
      }}
    >
      {panel}
    </dialog>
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

function subscribeWidth(update: () => void) {
  const query = globalThis.matchMedia(wide);

  query.addEventListener('change', update);

  return () => {
    query.removeEventListener('change', update);
  };
}

function readWidth() {
  return globalThis.matchMedia(wide).matches;
}

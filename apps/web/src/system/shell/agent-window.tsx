import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { css } from '../../styled-system/css';
import { useWebModules } from '../modules/use-web-modules.ts';

const card = css({
  backgroundColor: 'surface',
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

const close = css({
  cursor: 'pointer',
  paddingInline: '2',
  fontSize: 'xl',
  color: 'textMuted',
  borderRadius: 'lg',
  _hover: { backgroundColor: 'slip' },
});

const stack = css({
  display: 'flex',
  alignItems: 'center',
  flexDirection: 'column',
  gap: '2px',
  '& span': { backgroundColor: 'sky', borderRadius: 'full', height: '6px', width: '7' },
  '& span:first-child': { width: '5', transform: 'rotate(-12deg)', marginBottom: '1px' },
  '& span:last-child': { width: '9' },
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
      setHidden(!value);
      setOpened(!alongside && value);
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
      <span aria-hidden="true" className={stack}>
        <span />
        <span />
        <span />
      </span>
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
    <div className={card}>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '3',
        })}
      >
        <h2 className={css({ fontSize: 'xl', fontFamily: 'name' })}>nixie</h2>
        <button
          type="button"
          aria-label="Close what nixie is doing"
          className={close}
          onClick={() => {
            setVisible(false);
          }}
        >
          ×
        </button>
      </div>
      {modules.map((module) => (module.Glance ? <module.Glance key={module.name} /> : null))}
      <Link className={css({ display: 'block', paddingTop: '3', color: 'link' })} to="/activity">
        See all activity →
      </Link>
    </div>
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
        borderRadius: '2xl',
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

import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { ConfirmationDialog } from '../confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../pressable/pressable.tsx';

interface VersionLayoutProps {
  readonly version: number;
  readonly latest: number;
  readonly older?: ReactNode;
  readonly newer?: ReactNode;
  readonly current?: ReactNode;
  readonly history: ReactNode;
  readonly children: ReactNode;
}

const wideScreen = '(min-width: 64rem)';

const body = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: '4',
  minWidth: '0',
  alignItems: 'start',
  '&[data-wide]': { gridTemplateColumns: 'minmax(0, 1fr) minmax(13rem, 29%)', gap: '6' },
});

const wideHistory = css({
  position: 'sticky',
  top: '3',
  alignSelf: 'start',
  minWidth: '0',
  maxHeight: 'calc(100dvh - {sizes.appBar} - 3rem)',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  '& > h2': { textStyle: 'listTitle', paddingInline: '3' },
});

const revisions = css({
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
  padding: '1',
  minHeight: '0',
  '& > * + *': { marginTop: '2' },
});

const actions = css({
  display: 'flex',
  flexWrap: 'wrap',
  minWidth: '0',
  alignItems: 'center',
  gap: '2',
  _empty: { display: 'none' },
  '& > a': {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: '44px',
    paddingInline: '2',
    borderRadius: 'panelField',
    color: 'link',
    textStyle: 'noteStrong',
    _hover: { backgroundColor: 'bg.slip' },
  },
});

const position = css({
  display: 'flex',
  gap: '2',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  minHeight: '44px',
  color: 'text.muted',
  textStyle: 'noteStrong',
  fontVariantNumeric: 'tabular-nums',
});

export function VersionLayout(props: VersionLayoutProps): ReactNode {
  const [wide, setWide] = useState(() => globalThis.matchMedia(wideScreen).matches);
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (open) {
      picker.current
        ?.querySelector<HTMLElement>('[data-selected] [data-version-title] :is(button,a)')
        ?.focus();
    }
  }, [open]);

  useEffect(() => {
    const media = globalThis.matchMedia(wideScreen);

    const update = () => {
      setOpen(false);
      setWide(media.matches);
    };

    media.addEventListener('change', update);

    return () => {
      media.removeEventListener('change', update);
    };
  }, []);

  const close = () => {
    setOpen(false);
  };

  const label = `Version ${props.version} of ${props.latest}`;

  const navigation = (
    <div className={actions}>
      {props.older}
      {props.newer}
      {props.current}
    </div>
  );

  return (
    <div className={body} data-wide={wide || undefined}>
      <div
        className={css({
          display: 'grid',
          minWidth: '0',
          gap: '3',
          gridTemplateColumns: 'minmax(0,1fr)',
        })}
      >
        <div className={position}>
          <span role="status">{label}</span>
          {wide ? (
            navigation
          ) : (
            <Pressable
              label="History"
              kind="plain"
              size="small"
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => {
                setOpen(true);
              }}
              type="button"
            />
          )}
        </div>
        {wide ? null : navigation}
        {props.children}
      </div>
      {wide ? (
        <section aria-label="History" className={wideHistory}>
          <h2>History</h2>
          <div className={revisions}>{props.history}</div>
        </section>
      ) : null}
      {!wide && open ? (
        <ConfirmationDialog heading="History" onDismiss={close}>
          <div
            ref={picker}
            className={revisions}
            onClick={(event) => {
              if (
                event.target instanceof Element &&
                event.target.closest('[data-version-title] :is(button,a)')
              ) {
                close();
              }
            }}
          >
            {props.history}
          </div>
          <Pressable kind="plain" size="medium" type="button" label="Close" onClick={close} />
        </ConfirmationDialog>
      ) : null}
    </div>
  );
}

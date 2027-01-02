import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { PictureBlock } from '../../system/design/picture-block/picture-block.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { STARTING, startLiveDesktop } from './start-live-desktop.ts';
import type { LiveDesktop, StartViewer } from './types.ts';

const preview = css({
  aspectRatio: '16 / 10',
  marginBlock: '2',
  backgroundColor: 'canvas',
  borderRadius: 'xl',
  overflow: 'hidden',
  width: 'full',
});

const controls = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  alignItems: 'center',
  gap: '3',
  padding: '3',
  minHeight: '72px',
  borderRadius: 'panelField',
  backgroundColor: 'bg.slip',
  '&:has(> svg + p)': { gridTemplateColumns: 'auto minmax(0,1fr)' },
});

const descriptions = {
  connecting: 'Connecting…',
  waking: 'Waking the computer…',
  watching: 'View only',
  moving: 'The computer is moving to a new version.',
  ended: 'The connection ended.',
  failed: 'The computer is unavailable.',
  refused: 'You can’t watch the computer right now.',
};

interface ComputerGlanceProps {
  readonly readViewer?: () => Promise<StartViewer>;
}

export function ComputerGlance(props: ComputerGlanceProps): ReactNode {
  const nixie = useNixieClient();
  const screen = useRef<HTMLDivElement>(null);
  const [desktop, setDesktop] = useState<LiveDesktop | null>(null);

  const control = match(desktop?.status)
    .with(undefined, () => ({ watching: false, label: 'Watch live' }))
    .with('refused', () => ({ watching: false, label: null }))
    .with('failed', 'ended', () => ({ watching: false, label: 'Reconnect' }))
    .with('connecting', 'waking', 'moving', 'watching', () => ({
      watching: true,
      label: 'Stop watching',
    }))
    .exhaustive();

  const watching = control.watching;

  const viewer = useQuery({
    queryKey: ['computer', 'viewer'],
    queryFn: props.readViewer ?? readScreenViewer,
    enabled: watching,
    staleTime: Infinity,
    retry: false,
  });

  useEffect(
    () =>
      nixie.page.subscribe((isShown) => {
        if (!isShown) {
          setDesktop(null);
        }
      }),
    [nixie.page],
  );

  const startViewer = viewer.data;

  // Opening a live view can wake both the desktop and the agent.
  useEffect(() => {
    const target = screen.current;

    const live =
      watching && startViewer && target && nixie.page.isShown()
        ? startLiveDesktop(nixie, {
            target,
            startViewer,
            readOnly: true,
            onChange: setDesktop,
            onCopy: () => {},
          })
        : null;

    return live?.stop;
  }, [nixie, startViewer, watching]);

  const failed = watching && viewer.isError;
  const label = failed ? 'Try again' : control.label;

  const toggle = () => {
    if (failed) {
      void viewer.refetch();
    } else {
      const next = !watching && nixie.page.isShown() ? STARTING : null;

      setDesktop(next);
    }
  };

  return (
    <section aria-label="Computer">
      <div>
        <h3>Computer</h3>
        <Link
          className={pageStyles.sectionLink}
          to="/computer"
          onClick={() => {
            setDesktop(null);
          }}
        >
          Full view
        </Link>
      </div>
      <div className={controls}>
        {desktop === null || desktop.status === 'refused' ? <Monitor /> : null}
        {desktop === null ? null : (
          <p className={pageStyles.muted} role="status">
            {failed ? 'The viewer didn’t load.' : (desktop.refusal ?? descriptions[desktop.status])}
          </p>
        )}
        {label === null ? null : (
          <Pressable
            kind={watching ? 'plain' : 'sky'}
            size="small"
            label={label}
            onClick={toggle}
          />
        )}
      </div>
      <div
        aria-label="Computer preview"
        className={preview}
        hidden={desktop?.status !== 'watching' && desktop?.status !== 'waking'}
        inert
        ref={screen}
        role="img"
      />
    </section>
  );
}

async function readScreenViewer(): Promise<StartViewer> {
  const viewer = await import('./start-screen-viewer.ts');

  return viewer.startScreenViewer;
}

function Monitor(): ReactNode {
  return (
    <svg aria-hidden="true" width="62" height="48" viewBox="0 0 62 48">
      <PictureBlock tone="raised" border={2} radius={2} x={24} y={31} width={14} height={13} />
      <PictureBlock tone="raised" border={2} radius={3} x={16} y={41} width={30} height={6} />
      <PictureBlock tone="sky" border={2} radius={8} x={1} y={1} width={60} height={37} />
      <path
        className={css({ stroke: 'text.onBright' })}
        d="M17 19q4 5 8 0m12 0q4 5 8 0"
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

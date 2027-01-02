import { ListHeading, Note, PictureBlock, Pressable, Stack } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { PressLink } from '../../system/links/press-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { makePreviewViewer } from './make-preview-viewer.ts';
import { STARTING, startLiveDesktop } from './start-live-desktop.ts';
import type { LiveDesktop, StartViewer } from './types.ts';

const preview = css({
  aspectRatio: '16 / 10',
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
  '&:has(> svg + p + button) > button': { gridColumn: '1 / -1', justifySelf: 'end' },
});

const descriptions = {
  idle: null,
  unavailable: 'No computer. Set up a sandbox host to add one.',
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
  const [mode, setMode] = useState<'preview' | 'watch' | 'off'>('preview');
  const readViewer = props.readViewer ?? readScreenViewer;
  const watching = mode === 'watch';

  const viewer = useQuery({
    queryKey: ['computer', 'viewer'],
    queryFn: readViewer,
    enabled: watching,
    staleTime: Infinity,
    retry: false,
  });

  const startViewer = watching ? viewer.data : undefined;

  useEffect(() => {
    const target = screen.current;

    if (!target || mode === 'off') {
      return () => {};
    }

    let stop = () => {};
    let finished = false;
    let shown: boolean | null = null;

    const update = (visible: boolean) => {
      if (finished || visible === shown) {
        return;
      }

      shown = visible;

      stop();

      if (!visible) {
        setDesktop(null);

        if (mode === 'watch') {
          finished = true;

          setMode('preview');
        }

        return;
      }

      const start = mode === 'preview' ? makePreviewViewer(readViewer) : startViewer;

      if (start) {
        stop = startLiveDesktop(nixie, {
          target,
          startViewer: start,
          mode,
          onChange: (next) => {
            if (
              next.status === 'unavailable' ||
              next.status === 'refused' ||
              next.status === 'failed' ||
              next.status === 'ended'
            ) {
              finished = true;

              if (mode === 'watch') {
                setMode('off');
              }
            }

            setDesktop(next);
          },
          onCopy: () => {},
        }).stop;
      }
    };

    const unsubscribe = nixie.page.subscribe(update);

    update(nixie.page.isShown());

    return () => {
      unsubscribe();
      stop();
    };
  }, [mode, nixie, readViewer, startViewer]);

  const failed = watching && viewer.isError;
  const isPreview = mode === 'preview';
  const isShowing = desktop?.status === 'watching' || desktop?.status === 'waking';
  const showMonitor = !watching && !isShowing;

  const label = match({ failed, watching, isShowing, isPreview, status: desktop?.status })
    .with({ failed: true }, () => 'Try again')
    .with({ watching: true }, () => 'Stop watching')
    .with({ status: 'refused' }, { status: 'unavailable' }, { isShowing: true }, () => null)
    .with(
      { isPreview: false, status: 'failed' },
      { isPreview: false, status: 'ended' },
      () => 'Reconnect',
    )
    .otherwise(() => 'Watch live');

  const toggle = () => {
    if (failed) {
      void viewer.refetch();
    } else if (watching) {
      setMode('off');
      setDesktop(null);
    } else if (nixie.page.isShown()) {
      setMode('watch');
      setDesktop(STARTING);
    }
  };

  const description = match({ failed, isPreview, desktop })
    .with({ failed: true }, () => 'The viewer didn’t load.')
    .with({ desktop: null }, () => null)
    .with({ isPreview: true, desktop: { status: 'waking' } }, () => 'Connecting…')
    .with({ isPreview: true, desktop: { status: 'failed' } }, () => 'Preview unavailable.')
    .otherwise((state) => state.desktop?.refusal ?? descriptions[state.desktop?.status ?? 'idle']);

  // Nothing to watch, and the computer's own page says how to add one.
  if (isPreview && desktop?.status === 'unavailable') {
    return null;
  }

  return (
    <section aria-label="Computer">
      <Stack gap="tight">
        <ListHeading
          actions={
            <PressLink
              kind="plain"
              label="Full view"
              onClick={() => {
                setMode('off');
                setDesktop(null);
              }}
              size="small"
              to="/computer"
            />
          }
          level={3}
          size="group"
          title="Computer"
        />
        {isPreview && isShowing ? null : (
          <div className={controls}>
            {showMonitor ? <Monitor /> : null}
            {description === null ? null : <Note role="status">{description}</Note>}
            {label === null ? null : (
              <Pressable
                kind={watching ? 'plain' : 'sky'}
                size="small"
                label={label}
                onClick={toggle}
              />
            )}
          </div>
        )}
        <div
          aria-label="Computer preview"
          className={preview}
          hidden={!isShowing}
          inert
          ref={screen}
          role="img"
        />
      </Stack>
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

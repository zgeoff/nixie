import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { STARTING, startLiveDesktop } from './start-live-desktop.ts';
import type { LiveDesktop, StartViewer } from './types.ts';

const controls = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  justifyContent: 'space-between',
});

interface ComputerGlanceProps {
  readonly readViewer?: () => Promise<StartViewer>;
}

export function ComputerGlance(props: ComputerGlanceProps): ReactNode {
  const page = useNixieClient().page;
  const [watching, setWatching] = useState(false);

  useEffect(
    () =>
      page.subscribe((isShown) => {
        if (!isShown) {
          setWatching(false);
        }
      }),
    [page],
  );

  return (
    <section aria-label="Computer">
      <div className={controls}>
        <Pressable
          kind={watching ? 'plain' : 'sky'}
          size="small"
          aria-expanded={watching}
          label={watching ? 'Hide computer' : 'Show computer'}
          onClick={() => {
            setWatching(!watching && page.isShown());
          }}
        />
        <Link
          className={pageStyles.sectionLink}
          to="/computer"
          onClick={() => {
            setWatching(false);
          }}
        >
          Full view
        </Link>
      </div>
      {watching ? <Preview readViewer={props.readViewer ?? readScreenViewer} /> : null}
    </section>
  );
}

const preview = css({
  aspectRatio: '16 / 10',
  marginBlock: '2',
  backgroundColor: 'canvas',
  borderRadius: 'xl',
  overflow: 'hidden',
  width: 'full',
});

const descriptions = {
  connecting: 'Connecting…',
  waking: 'Waking the computer…',
  watching: 'Live preview · View only',
  moving: 'The computer is moving to a new version.',
  ended: 'The connection ended.',
  failed: 'The computer is unavailable.',
  refused: 'You can’t watch the computer right now.',
};

function Preview(props: Required<ComputerGlanceProps>): ReactNode {
  const nixie = useNixieClient();
  const screen = useRef<HTMLDivElement>(null);
  const [desktop, setDesktop] = useState<LiveDesktop>(STARTING);

  const viewer = useQuery({
    queryKey: ['computer', 'viewer'],
    queryFn: props.readViewer,
    staleTime: Infinity,
    retry: false,
  });

  const startViewer = viewer.data;

  useEffect(() => {
    const target = screen.current;

    const live =
      startViewer && target && nixie.page.isShown()
        ? startLiveDesktop(nixie, {
            target,
            startViewer,
            readOnly: true,
            onChange: setDesktop,
            onCopy: () => {},
          })
        : null;

    return live?.stop;
  }, [nixie, startViewer]);

  return (
    <>
      <div
        aria-label="Computer preview"
        className={preview}
        hidden={desktop.status !== 'waking' && desktop.status !== 'watching'}
        inert
        ref={screen}
        role="img"
      />
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '2',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          marginTop: '2',
        })}
      >
        <p className={pageStyles.muted} role="status">
          {viewer.isError
            ? 'The viewer didn’t load.'
            : (desktop.refusal ?? descriptions[desktop.status])}
        </p>
        {viewer.isError ? (
          <Pressable
            kind="plain"
            size="small"
            label="Try again"
            disabled={viewer.isFetching}
            onClick={() => {
              void viewer.refetch();
            }}
          />
        ) : null}
      </div>
    </>
  );
}

async function readScreenViewer(): Promise<StartViewer> {
  const viewer = await import('./start-screen-viewer.ts');

  return viewer.startScreenViewer;
}

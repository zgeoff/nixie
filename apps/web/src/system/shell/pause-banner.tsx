import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildActKey, buildActQuery } from '../act/build-act-query.ts';
import { runAct } from '../act/run-act.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { pickPause } from './pick-pause.ts';
import { ShownTime } from './shown-time.tsx';

const banner = css({
  borderBottomWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  fontSize: 'sm',
  gap: '2',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

const button = css({
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  cursor: 'pointer',
  _disabled: { cursor: 'default', opacity: 0.5 },
  paddingBlock: '1',
  paddingInline: '3',
});

// Says on every page that nixie is paused, by whom and since when, with the button that resumes it;
// while nixie runs, it offers the button that pauses it.
export function PauseBanner(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const status = useQuery(buildActQuery(nixie, 'kernel.status', {}));

  const refresh = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: buildActKey('kernel.status') });
  };

  const pause = useMutation({
    mutationFn: () => runAct(nixie, 'kernel.pause', {}),
    onSuccess: refresh,
  });

  const resume = useMutation({
    mutationFn: () => runAct(nixie, 'kernel.resume', {}),
    onSuccess: refresh,
  });

  if (status.data === undefined) {
    return null;
  }

  const paused = pickPause(status.data.holds);

  if (paused === null) {
    return (
      <div className={banner}>
        <div>
          <button
            className={button}
            disabled={pause.isPending}
            onClick={() => {
              pause.mutate();
            }}
            type="button"
          >
            Pause nixie
          </button>
        </div>
        {pause.isError ? <p role="alert">The pause did not finish. Try again.</p> : null}
      </div>
    );
  }

  return (
    <section aria-label="nixie is paused" className={banner}>
      <p role="status">
        nixie is paused by {paused.by} since <ShownTime atMs={paused.sinceMs} />. No task takes a
        new step until you resume it.
      </p>
      {paused.by === 'a restore' ? (
        <p>Approvals you gave before the restore will be asked again.</p>
      ) : null}
      {paused.canResume ? (
        <div>
          <button
            className={button}
            disabled={resume.isPending}
            onClick={() => {
              resume.mutate();
            }}
            type="button"
          >
            Resume nixie
          </button>
        </div>
      ) : null}
      {resume.isError ? <p role="alert">The resume did not finish. Try again.</p> : null}
    </section>
  );
}

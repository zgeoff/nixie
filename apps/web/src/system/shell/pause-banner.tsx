import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { describePressError } from '../errors/describe-press-error.ts';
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
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const holds = status.data?.holds;
  const pausePress = usePress('kernel.pause', holds);
  const resumePress = usePress('kernel.resume', holds);

  const refresh = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: buildOperationKey('kernel.status') });
  };

  const pause = useMutation({
    mutationFn: () => runOperation(pausePress, {}),
    onSuccess: refresh,
  });

  const resume = useMutation({
    mutationFn: () => runOperation(resumePress, {}),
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
        <PressWait state={pausePress.state} />
        {pause.isError ? (
          <p role="alert">{describePressError('The pause did not finish.', pause.error)}</p>
        ) : null}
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
      <PressWait state={resumePress.state} />
      {resume.isError ? (
        <p role="alert">{describePressError('The resume did not finish.', resume.error)}</p>
      ) : null}
    </section>
  );
}

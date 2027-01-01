import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { Pressable } from '../design/pressable/pressable.tsx';
import { describePressError } from '../errors/describe-press-error.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { PauseControl } from './pause-control.tsx';
import { pickPause } from './pick-pause.ts';
import { ShownTime } from './shown-time.tsx';

const banner = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'xl',
  marginBlock: '1',
  overflowWrap: 'anywhere',
  display: 'flex',
  flexDirection: 'column',
  fontSize: 'sm',
  gap: '2',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '3',
  width: 'calc(100% - 1rem)',
});

// on a phone the button stands in the menu
const fromTablet = css({ display: { base: 'none', md: 'block' } });

const row = css({
  alignItems: 'center',
  display: 'flex',
  gap: '2',
  justifyContent: 'space-between',
});

// Says on every page that nixie is paused and since when, with the button that resumes it;
// while nixie runs, it offers the button that pauses it.
export function PauseBanner(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const holds = status.data?.holds;
  const resumePress = usePress('kernel.resume', holds);

  const refresh = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: buildOperationKey('kernel.status') });
  };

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
      <div className={fromTablet}>
        <div className={banner}>
          <PauseControl holds={status.data.holds} />
        </div>
      </div>
    );
  }

  return (
    <section aria-label="nixie is paused" className={banner}>
      <div className={row}>
        <p role="status">
          <strong>nixie is paused{paused.isRestore ? ' by a restore' : ''}</strong> since{' '}
          <ShownTime atMs={paused.sinceMs} />.
        </p>
        <div className={css({ flexShrink: '0' })}>
          <Pressable
            kind="sky"
            label="Resume nixie"
            size="small"
            disabled={resume.isPending}
            onClick={() => {
              resume.mutate();
            }}
            type="button"
          />
        </div>
      </div>
      {paused.isRestore ? <p>Approvals you gave before the restore will be asked again.</p> : null}
      <PressWait press={resumePress} />
      {resume.isError ? (
        <p role="alert">{describePressError('The resume did not finish.', resume.error)}</p>
      ) : null}
    </section>
  );
}

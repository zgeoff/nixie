import { Pressable } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { PressError } from '../act/press-error.tsx';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { PageNotice } from './page-notice.tsx';
import { PauseControl } from './pause-control.tsx';
import { pickPause } from './pick-pause.ts';
import { ShownTime } from './shown-time.tsx';

// on a phone the button stands in the menu
const fromTablet = css({
  display: { base: 'none', md: 'block' },
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingInline: '4',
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
        <PauseControl holds={status.data.holds} />
      </div>
    );
  }

  return (
    <section aria-label="nixie is paused">
      <PageNotice
        action={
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
        }
        tone="plain"
      >
        <p role="status">
          <strong>nixie is paused{paused.isRestore ? ' by a restore' : ''}</strong> since{' '}
          <ShownTime atMs={paused.sinceMs} />.
        </p>
        {paused.isRestore ? (
          <p>Approvals you gave before the restore will be asked again.</p>
        ) : null}
        <PressWait press={resumePress} />
        <PressError error={resume.error}>The resume did not finish.</PressError>
      </PageNotice>
    </section>
  );
}

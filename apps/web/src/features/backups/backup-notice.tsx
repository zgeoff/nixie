import { resumeWarning } from '@heynixie/backup-set/resume-warning';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useEachMinute } from '../../system/utils/use-each-minute.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { BackupsOn } from './types.ts';

const line = css({
  borderBottomWidth: '1px',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

const link = css({ color: 'link', textDecoration: 'underline' });

const GUIDE_URL =
  'https://github.com/zgeoff/nixie/blob/main/docs/runbooks/backup-and-restore.md#go-forward-to-a-later-backup';

// Says on every page that a backup failed or is late, and before a resume, what the resume ends. It
// opens the page of the backups.
export function BackupNotice(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'backups.read', {}));

  // A backup grows late with no event. The page of the backups shows the same answer, so this keeps
  // that page current too.
  useEachMinute(() => {
    if (globalThis.document.visibilityState === 'visible') {
      void read.refetch();
    }
  });

  if (read.data?.state !== 'on') {
    return null;
  }

  const backups = read.data;

  if (backups.notice === null && !backups.waitsForResume) {
    return null;
  }

  return (
    <p className={line} role="alert">
      {backups.notice === null ? null : (
        <>
          <NoticeSentence notice={backups.notice} waitsForResume={backups.waitsForResume} />{' '}
        </>
      )}
      {backups.waitsForResume ? (
        <>
          {resumeWarning.before}
          <a className={link} href={GUIDE_URL} rel="noopener noreferrer" target="_blank">
            {resumeWarning.guide}
          </a>
          {resumeWarning.after}{' '}
        </>
      ) : null}
      <Link className={link} to="/backups">
        See your backups
      </Link>
    </p>
  );
}

interface NoticeSentenceProps {
  readonly notice: NonNullable<BackupsOn['notice']>;
  readonly waitsForResume: boolean;
}

function NoticeSentence(props: NoticeSentenceProps): ReactNode {
  const since = <ShownTime atMs={props.notice.sinceMs} />;

  if (props.waitsForResume) {
    return 'nixie makes no backup until you resume it after the restore.';
  }

  return match(props.notice.cause)
    .with('failed', () => (
      <>
        Backups have failed since {since}. nixie keeps its data, and tries again with the next one.
      </>
    ))
    .with('late', () => (
      <>
        A backup has been late since {since}, because nothing sent it to storage. Check that the
        backup job runs.
      </>
    ))
    .with('check', () => <>The check of your newest backup has failed since {since}.</>)
    .exhaustive();
}

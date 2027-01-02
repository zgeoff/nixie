import { queryOptions, useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { runRead } from '../../system/act/run-read.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pickAskingThreadID } from '../../system/questions/pick-asking-thread-id.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import { ChangeNotice } from '../../system/timeline/change-notice.tsx';
import type { NixieClient } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileChanges } from './file-changes.tsx';
import { formatVersion } from './format-version.ts';
import type { SkillFile, SkillNotice as SkillNoticeData } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';

export interface SkillNoticeProps {
  readonly notice: SkillNoticeData;
  readonly isInTool?: boolean;
}

export function formatSkillChange(notice: SkillNoticeData): string {
  return `${notice.isNew ? 'Added' : 'Updated'} skill “${notice.name}”`;
}

// The asking thread and final ruling stay the same after the action has finished.
export function buildSkillActionQuery(nixie: NixieClient, actionID: string) {
  return queryOptions({
    queryKey: ['skill-notice-ruling', actionID],
    queryFn: async () => {
      const activity = await runRead(nixie, 'kernel.activity', { actionID });

      const record = activity.records.find((candidate) => candidate.id === actionID);

      return {
        inboxID: record === undefined ? null : pickAskingThreadID(record),
        ruling: record?.rulings.at(-1)?.ruling,
      };
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
}

// One line under a turn for a version of a skill that nixie saved in it, with the rule that let it.
// It opens to all that differs from the previous version of the skill.
export function SkillNotice(props: SkillNoticeProps): ReactNode {
  const notice = props.notice;
  const nixie = useNixieClient();
  const activity = useQuery(buildSkillActionQuery(nixie, notice.actionID));
  const ruling = activity.data?.ruling;
  const rules = useSubjectNames(ruling?.reason.credits.map((credit) => credit.item) ?? []);
  const under = rules.length === 0 ? '' : ` under ${rules.join(' and ')}`;
  const summary = `${formatSkillChange(notice)}${under}`;

  if (props.isInTool === true) {
    return (
      <>
        {rules.length === 0 ? null : <p>Allowed by {rules.join(' and ')}</p>}
        <NoticeChange notice={notice} />
      </>
    );
  }

  return (
    <ChangeNotice role="note" summary={summary} tone="yellow">
      <NoticeChange notice={notice} />
    </ChangeNotice>
  );
}

const block = css({ display: 'flex', flexDirection: 'column', gap: '2' });

const actions = css({
  display: 'flex',
  alignItems: 'center',
  columnGap: '24px',
  flexWrap: 'wrap',
  minHeight: '44px',
});

function NoticeChange(props: SkillNoticeProps): ReactNode {
  const notice = props.notice;

  const opened = useVisitRead({
    operation: 'skills.open',
    input: { skillID: notice.skillID, version: notice.number },
    isEnabled: true,
  });

  const change = opened.data?.history.find((entry) => entry.changeID === notice.changeID);
  const isRestore = change?.kind === 'restore';
  const retires = notice.isNew || isRestore;

  const previous = useVisitRead({
    operation: 'skills.open',
    input: { skillID: notice.skillID, version: notice.number - 1 },
    isEnabled: opened.data !== null && opened.data !== undefined && !retires && notice.number > 1,
  });

  const before = notice.isNew ? [] : previous.data?.contents;

  return (
    <div className={block}>
      <p>
        Version <code>{formatVersion(notice.version)}</code>
      </p>
      {opened.isError ? (
        <p role="alert">The change did not load. {describeRequestError(opened.error)}</p>
      ) : null}
      {opened.data === null ? <p>This version was forgotten.</p> : null}
      {previous.isError ? (
        <p role="alert">
          The previous version did not load. {describeRequestError(previous.error)}
        </p>
      ) : null}
      {previous.data === null ? <p>The previous version was forgotten.</p> : null}
      {opened.data && before !== undefined ? (
        <FileChanges after={opened.data.contents} before={before} label="Skill changes" />
      ) : null}
      <div className={actions}>
        <NoticeUndo
          before={before}
          canUndo={
            opened.data !== null && opened.data !== undefined && (retires || before !== undefined)
          }
          notice={notice}
          retires={retires}
        />
        <Link params={{ skillID: notice.skillID }} to="/skills/$skillID">
          Open the skill
        </Link>
      </div>
    </div>
  );
}

interface NoticeUndoProps extends SkillNoticeProps {
  readonly before: readonly SkillFile[] | undefined;
  readonly canUndo: boolean;
  readonly retires: boolean;
}

function NoticeUndo(props: NoticeUndoProps): ReactNode {
  const notice = props.notice;
  const retire = usePress('skills.retire', notice);
  const write = usePress('skills.write', notice);
  const readAgain = useSkillReads();

  const undo = useMutation({
    mutationFn: async () => {
      if (props.retires) {
        await runOperation(retire, { name: notice.name, changeID: notice.changeID });
      } else if (props.before !== undefined) {
        await runOperation(write, {
          name: notice.name,
          version: notice.version,
          changeID: notice.changeID,
          files: [...props.before],
        });
      }
    },
    onSettled: readAgain,
  });

  if (undo.isSuccess) {
    return <p role="status">Undone.</p>;
  }

  if (!notice.isInForce) {
    return <p>The skill has changed since then.</p>;
  }

  if (!props.canUndo) {
    return null;
  }

  return (
    <>
      <p className={css({ display: 'flex', alignItems: 'center', gap: '16px', minHeight: '44px' })}>
        {props.retires ? 'Undo retires the skill.' : 'Undo puts back the previous version.'}{' '}
        <TextAction
          size="detail"
          disabled={undo.isPending}
          onClick={() => {
            undo.mutate();
          }}
        >
          Undo
        </TextAction>
      </p>
      <PressWait press={retire} />
      <PressWait press={write} />
      {undo.isError ? (
        <p role="alert">{describePressError('The undo did not finish.', undo.error)}</p>
      ) : null}
    </>
  );
}

import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { runRead } from '../../system/act/run-read.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileChanges } from './file-changes.tsx';
import { formatVersion } from './format-version.ts';
import type { SkillFile, SkillNotice as SkillNoticeData } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';

export interface SkillNoticeProps {
  readonly notice: SkillNoticeData;
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });
const toggle = css({ color: 'link', textDecoration: 'underline' });

// One line under a turn for a version of a skill that nixie saved in it, with the rule that let it.
// It opens to all that differs from the previous version of the skill.
export function SkillNotice(props: SkillNoticeProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const notice = props.notice;
  const nixie = useNixieClient();
  const what = notice.isNew ? 'the new skill' : 'a new version of the skill';

  // The rulings of an action that is done never change, so this key stays out of the live reads, which
  // read the activity again on every event.
  const activity = useQuery({
    queryKey: ['skill-notice-ruling', notice.actionID],
    queryFn: () => runRead(nixie, 'kernel.activity', { actionID: notice.actionID }),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const ruling = activity.data?.records[0]?.rulings.at(-1)?.ruling;
  const rules = useSubjectNames(ruling?.reason.credits.map((credit) => credit.item) ?? []);
  const under = rules.length === 0 ? '' : `, under ${rules.join(' and ')}`;

  return (
    <li className={quiet} role="note">
      <span>
        nixie saved {what} {notice.name}, version {formatVersion(notice.version)}
        {under}.
      </span>
      {' · '}
      <button
        aria-expanded={isOpen}
        className={toggle}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {isOpen ? 'Hide' : 'View'}
      </button>
      {isOpen ? <NoticeChange notice={notice} /> : null}
    </li>
  );
}

const block = css({ display: 'flex', flexDirection: 'column', gap: '2', marginTop: '2' });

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
      <NoticeUndo
        before={before}
        canUndo={
          opened.data !== null && opened.data !== undefined && (retires || before !== undefined)
        }
        notice={notice}
        retires={retires}
      />
      <Link className={toggle} params={{ skillID: notice.skillID }} to="/skills/$skillID">
        Open the skill
      </Link>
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
      <p>
        {props.retires ? 'Undo retires the skill.' : 'Undo puts back the previous version.'}{' '}
        <button
          className={toggle}
          disabled={undo.isPending}
          onClick={() => {
            undo.mutate();
          }}
          type="button"
        >
          Undo
        </button>
      </p>
      <PressWait press={retire} />
      <PressWait press={write} />
      {undo.isError ? (
        <p role="alert">{describePressError('The undo did not finish.', undo.error)}</p>
      ) : null}
    </>
  );
}

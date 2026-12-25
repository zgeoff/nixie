import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { runRead } from '../../system/act/run-read.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileChanges } from './file-changes.tsx';
import { formatVersion } from './format-version.ts';
import type { SkillNotice as SkillNoticeData } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';

export interface SkillNoticeProps {
  readonly notice: SkillNoticeData;
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });
const toggle = css({ color: 'link', textDecoration: 'underline' });

// One line under a turn for a version of a skill that nixie saved in it, with the rule that let it.
// It opens to the changed words.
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
  const nixie = useNixieClient();

  const opened = useQuery(
    buildOperationQuery(nixie, 'skills.open', { skillID: notice.skillID, version: notice.number }),
  );

  return (
    <div className={block}>
      {opened.isError ? (
        <p role="alert">The change did not load. {describeCallError(opened.error)}</p>
      ) : null}
      {opened.data === undefined ? null : (
        <OpenedChange after={opened.data.contents} before={opened.data.before} />
      )}
      {match(notice.undo)
        .with('available', () => <NoticeControls notice={notice} />)
        .with('undone', () => <p role="status">Undone.</p>)
        .with('changed-since', () => <p>The skill changed after this version.</p>)
        .exhaustive()}
      <Link className={toggle} params={{ skillID: notice.skillID }} to="/skills/$skillID">
        Open the skill
      </Link>
    </div>
  );
}

interface OpenedChangeProps {
  readonly before: Parameters<typeof FileChanges>[0]['before'] | null;
  readonly after: Parameters<typeof FileChanges>[0]['after'];
}

function OpenedChange(props: OpenedChangeProps): ReactNode {
  return props.before === null ? (
    <p>What came before it was forgotten, so its changes can't be shown.</p>
  ) : (
    <FileChanges after={props.after} before={props.before} label="Skill changes" />
  );
}

const controls = css({ display: 'flex', flexWrap: 'wrap', gap: '2' });

function NoticeControls(props: SkillNoticeProps): ReactNode {
  const notice = props.notice;
  const undo = usePress('skills.undo', notice);
  const retire = usePress('skills.retire', notice);
  const readAgain = useSkillReads();

  const change = useMutation({
    mutationFn: async (picked: 'undo' | 'retire') => {
      await match(picked)
        .with('undo', () => runOperation(undo, { changeID: notice.changeID }))
        .with('retire', () => runOperation(retire, { name: notice.name }))
        .exhaustive();
    },
    onSettled: readAgain,
  });

  return (
    <>
      <div className={controls}>
        <button
          disabled={change.isPending}
          onClick={() => {
            change.mutate('undo');
          }}
          type="button"
        >
          Undo
        </button>
        <button
          disabled={change.isPending}
          onClick={() => {
            change.mutate('retire');
          }}
          type="button"
        >
          {notice.hasYours ? 'Put yours back' : 'Remove the skill'}
        </button>
      </div>
      <PressWait press={undo} />
      <PressWait press={retire} />
      {change.isError ? (
        <p role="alert">{describePressError('The change did not finish.', change.error)}</p>
      ) : null}
    </>
  );
}

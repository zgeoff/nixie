import { Inline, Stack, TextAction } from '@heynixie/design-system';
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { runRead } from '../../system/act/run-read.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import { pickAskingThreadID } from '../../system/questions/pick-asking-thread-id.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import { ChangeNotice } from '../../system/timeline/change-notice.tsx';
import type { NixieClient } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileChanges } from './file-changes.tsx';
import { formatVersion } from './format-version.ts';
import type { SkillFile, SkillNotice as SkillNoticeData } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';

interface SkillNoticeProps {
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
    <Stack gap="tight">
      <p>
        Version <code>{formatVersion(notice.version)}</code>
      </p>
      <ReadProblem read={opened}>The change did not load.</ReadProblem>
      {opened.data === null ? <p>This version was forgotten.</p> : null}
      <ReadProblem read={previous}>The previous version did not load.</ReadProblem>
      {previous.data === null ? <p>The previous version was forgotten.</p> : null}
      {opened.data && before !== undefined ? (
        <FileChanges after={opened.data.contents} before={before} label="Skill changes" />
      ) : null}
      <Inline gap="loose">
        <NoticeUndo
          before={before}
          canUndo={
            opened.data !== null && opened.data !== undefined && (retires || before !== undefined)
          }
          notice={notice}
          retires={retires}
        />
        <InlineLink params={{ skillID: notice.skillID }} to="/skills/$skillID">
          Open the skill
        </InlineLink>
      </Inline>
    </Stack>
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
      <PressError error={undo.error}>The undo did not finish.</PressError>
    </>
  );
}

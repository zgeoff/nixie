import { ORPCError } from '@orpc/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { LiveRecord } from '../conversation/use-live-records';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { ViewToggle } from './view-toggle';
import { WordDiff } from './word-diff';

export interface SkillNoticeProps {
  readonly notice: NonNullable<LiveRecord['skillNotice']>;
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });

// A version is a 64-character hash, so the notice shows its first 12 characters, as a commit does.
const versionLength = 12;

export function SkillNotice(props: SkillNoticeProps): ReactNode {
  const [isOpen, setIsOpen] = useState(false);
  const notice = props.notice;
  const version = notice.skillHash.slice(0, versionLength);
  const what = notice.isNew ? 'the new skill' : 'a new version of the skill';

  return (
    <li className={quiet} role="note">
      <span>
        nixie saved {what} {notice.name}, version {version}, under your rule {notice.ruleID}.
      </span>
      {' · '}
      <ViewToggle
        isOpen={isOpen}
        onToggle={() => {
          setIsOpen(!isOpen);
        }}
      />
      {isOpen ? <SkillChange approvalID={notice.approvalID} /> : null}
    </li>
  );
}

interface SkillChangeProps {
  readonly approvalID: string;
}

const files = css({ display: 'flex', flexDirection: 'column', gap: '2', marginTop: '2' });
const fileText = css({ color: 'text', fontFamily: 'mono', whiteSpace: 'pre-wrap' });

function SkillChange(props: SkillChangeProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [isUndone, setUndone] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const input = { approvalID: props.approvalID };
  const change = useQuery(nixie.queryUtils.definitions.readSkillChange.queryOptions({ input }));

  const undo = useMutation({
    mutationFn: () => nixie.client.definitions.undoSkill(input),
    onSuccess: () => {
      setUndone(true);
      setRefusal(null);
    },
    onError: (error) => {
      setRefusal(formatSkillRefusal(error));
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: nixie.queryUtils.definitions.readSkillChange.key({ input }),
      }),
  });

  if (change.data === undefined) {
    return change.isError ? <p role="alert">The change could not load. Try again.</p> : null;
  }

  const undoes = change.data.isInRepo
    ? 'Undo puts back the version in your definitions repo.'
    : 'Undo removes the skill.';

  return (
    <div>
      <ul aria-label="Skill changes" className={files}>
        {change.data.files.map((file) => (
          <li aria-label={file.path} key={file.path}>
            <p>{file.path}</p>
            <p className={fileText}>
              <WordDiff after={file.after ?? ''} before={file.before ?? ''} />
            </p>
          </li>
        ))}
      </ul>
      {change.data.isInForce && !isUndone ? (
        <p>
          {undoes}{' '}
          <button
            disabled={undo.isPending}
            name="undo-skill"
            onClick={() => {
              undo.mutate();
            }}
            type="button"
          >
            Undo
          </button>
        </p>
      ) : null}
      {isUndone ? <p role="status">Undone.</p> : null}
      {change.data.isInForce || isUndone ? null : <p>This version is no longer in force.</p>}
      {refusal === null ? null : <p role="alert">{refusal}</p>}
    </div>
  );
}

// The sentence that shows beside the notice when its undo is refused
function formatSkillRefusal(error: unknown): string {
  if (error instanceof ORPCError && error.code === 'NOT_IN_FORCE') {
    return 'This skill is no longer in force.';
  }

  if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
    return 'That skill no longer exists.';
  }

  return 'The undo did not finish. Try again.';
}

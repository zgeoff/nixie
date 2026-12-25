import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileChanges } from './file-changes.tsx';
import type { SkillChange, WrittenSkill } from './types.ts';

export interface SkillHistoryProps {
  // the newest version of the skill
  readonly skill: WrittenSkill;
}

// Every change of the skill, newest first. Each version opens to its changed words and its files.
export function SkillHistory(props: SkillHistoryProps): ReactNode {
  const actors = useActors();

  return (
    <section aria-label="History">
      <h2 className={pageStyles.subheading}>History</h2>
      <ol className={pageStyles.list}>
        {props.skill.history.map((change) => (
          <HistoryEntry
            change={change}
            key={change.changeID}
            skillID={props.skill.skillID}
            who={formatActor(change.actorID, actors.youID, actors.labels)}
          />
        ))}
      </ol>
    </section>
  );
}

interface HistoryEntryProps {
  readonly skillID: string;
  readonly change: SkillChange;
  readonly who: string;
}

function HistoryEntry(props: HistoryEntryProps): ReactNode {
  const change = props.change;
  const [isOpen, setOpen] = useState(false);
  const hasFiles = change.kind === 'write' || change.kind === 'edit';

  const what = match(change.kind)
    .with('write', 'edit', () => `Version ${String(change.version)}`)
    .with('retire', () => 'Retired')
    .with('restore', () => 'Brought back')
    .exhaustive();

  return (
    <li aria-label={what} className={pageStyles.row}>
      <span className={pageStyles.muted}>
        {what} by {props.who} · <ShownTime atMs={change.atMs} />
      </span>
      {hasFiles ? (
        <div className={pageStyles.actions}>
          <button
            aria-expanded={isOpen}
            className={pageStyles.button}
            onClick={() => {
              setOpen(!isOpen);
            }}
            type="button"
          >
            {isOpen ? 'Hide' : 'View'}
          </button>
        </div>
      ) : null}
      {isOpen ? <VersionView skillID={props.skillID} version={change.version} /> : null}
    </li>
  );
}

interface VersionViewProps {
  readonly skillID: string;
  readonly version: number;
}

const fileText = css({ fontFamily: 'mono', fontSize: 'xs', whiteSpace: 'pre-wrap' });

function VersionView(props: VersionViewProps): ReactNode {
  const nixie = useNixieClient();
  const [isAgainstYours, setAgainstYours] = useState(false);

  const opened = useQuery(
    buildOperationQuery(nixie, 'skills.open', { skillID: props.skillID, version: props.version }),
  );

  if (opened.data === undefined) {
    return opened.isError ? (
      <p role="alert">The version did not load. {describeCallError(opened.error)}</p>
    ) : (
      <p className={pageStyles.muted}>Loading the version…</p>
    );
  }

  const skill = opened.data;
  const before = isAgainstYours ? skill.yours : skill.before;

  return (
    <div className={pageStyles.stack}>
      {skill.yours === null ? null : (
        <label className={pageStyles.check}>
          <input
            checked={isAgainstYours}
            onChange={(event) => {
              setAgainstYours(event.target.checked);
            }}
            type="checkbox"
          />
          Compare with your skill
        </label>
      )}
      {before === null ? (
        <p>What came before it was forgotten, so its changes can't be shown.</p>
      ) : (
        <FileChanges after={skill.contents} before={before} label="Changed words" />
      )}
      <details>
        <summary>All its files</summary>
        <ul aria-label="All its files" className={pageStyles.list}>
          {skill.contents.map((file) => (
            <li aria-label={file.path} key={file.path}>
              <p>{file.path}</p>
              <pre className={fileText}>{file.text}</pre>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

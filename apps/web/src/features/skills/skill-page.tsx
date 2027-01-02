import { ORPCError } from '@orpc/client';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatSkillPlace } from './format-skill-place.ts';
import { formatVersion } from './format-version.ts';
import { SkillControls } from './skill-controls.tsx';
import { SkillEditor } from './skill-editor.tsx';
import { SkillFilesList } from './skill-files-list.tsx';
import { SkillHistory } from './skill-history.tsx';
import { SkillSwitch } from './skill-switch.tsx';
import type { OpenedSkill } from './types.ts';

export interface SkillPageProps {
  // its ID, or the name of one that comes with nixie, such as screens:widgets
  readonly skillID: string;
}

// One skill: its files, its switch, what you can do with it, and its history.
export function SkillPage(props: SkillPageProps): ReactNode {
  const [forgotten, setForgotten] = useState<true | null>(null);

  const opened = useVisitRead({
    operation: 'skills.open',
    input: pickInput(props.skillID),
    isEnabled: forgotten === null,
  });

  const isGone = opened.data === null;

  if (forgotten !== null) {
    return (
      <main className={pageStyles.page}>
        <p role="status">The skill is forgotten.</p>
        <AfterForgetLines />
        <BackLink to="/skills" label="Back to the skills" />
      </main>
    );
  }

  return (
    <main className={pageStyles.page}>
      <BackLink to="/skills" label="Skills" />
      {opened.isPending ? <p className={pageStyles.muted}>Loading the skill…</p> : null}
      {isGone ? <p role="alert">No skill has this ID. It may be forgotten.</p> : null}
      {opened.isError && !isGone ? (
        <p role="alert">
          The skill did not load. {describeRequestError(opened.error)}{' '}
          <Pressable
            kind="plain"
            size="small"
            label="Try again"
            onClick={() => {
              void opened.refetch();
            }}
          />
        </p>
      ) : null}
      {opened.data === undefined ||
      opened.data === null ||
      (opened.isError && !isTemporaryFailure(opened.error)) ? null : (
        <div hidden={opened.isError}>
          <SkillView
            onForgotten={() => {
              setForgotten(true);
            }}
            skill={opened.data}
          />
        </div>
      )}
    </main>
  );
}

// No ID has a colon, and the name of each skill that comes with nixie has one.
function pickInput(skillID: string): { skillID: string } | { name: string } {
  return skillID.includes(':') ? { name: skillID } : { skillID };
}

// Keep an editor mounted through a lost connection, but drop its words on access changes.
function isTemporaryFailure(error: unknown): boolean {
  if (error instanceof ActionFailureError) {
    return (
      error.result.kind === 'unreachable' ||
      error.result.kind === 'stopped' ||
      error.result.kind === 'failed'
    );
  }

  if (error instanceof ORPCError) {
    return (
      error.code === 'STOPPED' ||
      error.code === 'INTERNAL_SERVER_ERROR' ||
      error.code === 'SERVICE_UNAVAILABLE' ||
      error.code === 'GATEWAY_TIMEOUT' ||
      error.code === 'BAD_GATEWAY'
    );
  }

  return error instanceof TypeError || error instanceof NoAnswerError;
}

interface SkillViewProps {
  readonly skill: OpenedSkill;
  readonly onForgotten: () => void;
}

function SkillView(props: SkillViewProps): ReactNode {
  const skill = props.skill;
  const skillID = skill.skillID;
  const place = formatSkillPlace(skill);
  const written = skillID === null ? null : { ...skill, skillID };

  return (
    <article aria-label={skill.name} className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>{skill.name}</h1>
        <div className={pageStyles.actions}>
          {skill.state === 'in-force' ? <SkillSwitch skill={skill} /> : null}
          {written === null ? null : (
            <SkillControls
              key={`${written.skillID}/${written.version}/${written.state}`}
              onForgotten={props.onForgotten}
              skill={written}
            />
          )}
        </div>
      </div>
      <p>{skill.description}</p>
      <p className={pageStyles.muted}>
        {place === null ? null : `${place} · `}Version {formatVersion(skill.version)}
      </p>
      {written === null ? (
        <section aria-label="Files" className={pageStyles.stack}>
          <h2 className={pageStyles.subheading}>Files</h2>
          <p className={pageStyles.muted}>
            You can read this built-in skill and turn it on or off.
          </p>
          <SkillFilesList files={skill.contents} label="Files" />
        </section>
      ) : (
        <>
          <SkillEditor skill={written} />
          <SkillHistory skill={written} />
        </>
      )}
    </article>
  );
}

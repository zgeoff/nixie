import { Loading, Page, PageHeader, Section } from '@heynixie/design-system';
import { ORPCError } from '@orpc/client';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { useKeptFocus } from '../../system/utils/use-kept-focus.ts';
import { formatSkillFacts } from './format-skill-facts.ts';
import { SkillControls } from './skill-controls.tsx';
import { SkillEditor } from './skill-editor.tsx';
import { SkillFilesList } from './skill-files-list.tsx';
import { SkillHistory } from './skill-history.tsx';
import { SkillSwitch } from './skill-switch.tsx';

interface SkillPageProps {
  // its ID, or the name of one that comes with nixie, such as screens:widgets
  readonly skillID: string;
}

// One skill: its files, its switch, what you can do with it, and its history.
export function SkillPage(props: SkillPageProps): ReactNode {
  const [forgotten, setForgotten] = useState<true | null>(null);
  const page = useRef<HTMLElement>(null);

  // Bring back goes once the skill is in force, and the other controls start anew.
  useKeptFocus(page);

  const opened = useVisitRead({
    operation: 'skills.open',
    input: pickInput(props.skillID),
    isEnabled: forgotten === null,
  });

  const isGone = opened.data === null;
  const isHidden = forgotten !== null || (opened.isError && !isTemporaryFailure(opened.error));
  const skill = isHidden ? null : (opened.data ?? null);

  // nixie names a skill of its own by its name alone
  const written =
    skill === null || skill.skillID === null ? null : { ...skill, skillID: skill.skillID };

  return (
    <Page ref={page}>
      <PageHeader
        actions={
          skill === null ? null : (
            <>
              {skill.state === 'in-force' ? <SkillSwitch skill={skill} /> : null}
              {written === null ? null : (
                <SkillControls
                  key={`${written.skillID}/${written.version}/${written.state}`}
                  onForgotten={() => {
                    setForgotten(true);
                  }}
                  skill={written}
                />
              )}
            </>
          )
        }
        back={<BackLink label="Back to skills" to="/skills" />}
        facts={skill === null ? null : formatSkillFacts(skill)}
        title={skill?.name ?? 'Skill'}
      />
      {forgotten === null ? (
        <>
          {opened.isPending ? <Loading>Loading the skill…</Loading> : null}
          {isGone ? (
            <p role="alert">No skill has this ID. It may be forgotten.</p>
          ) : (
            <ReadProblem read={opened}>The skill did not load.</ReadProblem>
          )}
        </>
      ) : (
        <div>
          <p role="status">The skill is forgotten.</p>
          <AfterForgetLines />
        </div>
      )}
      {skill === null ? null : <p>{skill.description}</p>}
      {skill === null || written !== null ? null : (
        <Section detail="You can read this built-in skill and turn it on or off." title="Files">
          <SkillFilesList files={skill.contents} label="Files" />
        </Section>
      )}
      {written === null ? null : (
        <>
          <SkillEditor skill={written} />
          <SkillHistory skill={written} />
        </>
      )}
    </Page>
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

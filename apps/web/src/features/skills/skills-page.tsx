import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddSkill } from './add-skill.tsx';
import { formatSkillPlace } from './format-skill-place.ts';
import { formatVersion } from './format-version.ts';
import { SkillSwitch } from './skill-switch.tsx';

// The skills and their switches, with a form to add a skill.
export function SkillsPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const listed = useQuery(buildOperationQuery(nixie, 'skills.list', {}));
  const skills = listed.data?.skills ?? [];
  const shown = skills.filter((skill) => isAll || skill.state !== 'retired');

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Skills</h1>
      <p className={pageStyles.muted}>
        The assistant reads a skill before work that matches it. A skill you turn off stays out of
        the conversation.
      </p>
      <label className={pageStyles.check}>
        <input
          checked={isAll}
          onChange={(event) => {
            setAll(event.target.checked);
          }}
          type="checkbox"
        />
        Show retired skills
      </label>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the skills…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The skills did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && shown.length === 0 ? (
        <p className={pageStyles.muted}>No skill is in force. Add one below.</p>
      ) : null}
      <ul aria-label="Skills" className={pageStyles.list}>
        {shown.map((skill) => {
          const place = formatSkillPlace(skill);

          return (
            <li className={pageStyles.row} key={skill.skillID ?? skill.name}>
              <Link
                className={pageStyles.link}
                params={{ skillID: skill.skillID ?? skill.name }}
                to="/skills/$skillID"
              >
                {skill.name}
              </Link>
              <span>{skill.description}</span>
              <span className={pageStyles.muted}>
                {place === null ? null : `${place} · `}Version {formatVersion(skill.version)}
              </span>
              {skill.state === 'in-force' ? <SkillSwitch skill={skill} /> : null}
            </li>
          );
        })}
      </ul>
      {listed.data === undefined ? null : <AddSkill skills={skills} />}
    </main>
  );
}

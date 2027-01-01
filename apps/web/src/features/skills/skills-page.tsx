import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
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
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const listed = useQuery(buildOperationQuery(nixie, 'skills.list', {}));
  const skills = listed.data?.skills ?? [];

  const shown = new Set(
    skills.filter(
      (skill) =>
        (isAll || skill.state !== 'retired') &&
        [skill.name, skill.description].some((text) => text.toLowerCase().includes(needle)),
    ),
  );

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Skills</h1>
      <p className={pageStyles.muted}>
        The assistant reads a skill before work that matches it. A skill you turn off stays out of
        the conversation.
      </p>
      <div className={pageStyles.rowHeader}>
        <div className={css({ flex: '1 1 15rem' })}>
          <SearchField words={query} onSearch={setQuery} label="Find a skill" />
        </div>
        <label className={pageStyles.check}>
          <TickBox isTicked={isAll} label="Show retired skills" onTick={setAll} />
          Show retired skills
        </label>
      </div>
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
      {listed.isSuccess && shown.size === 0 ? (
        <p role="status" className={pageStyles.muted}>
          {needle === '' ? 'No skill is in force. Add one below.' : 'No skills match your search.'}
        </p>
      ) : null}
      <ul aria-label="Skills" className={pageStyles.list}>
        {skills.map((skill) => {
          const place = formatSkillPlace(skill);

          return (
            <li
              hidden={!shown.has(skill)}
              className={shown.has(skill) ? pageStyles.row : undefined}
              key={skill.skillID ?? skill.name}
            >
              <div className={pageStyles.rowHeader}>
                <Link
                  className={css({
                    textStyle: 'panelTitle',
                    _hover: { textDecoration: 'underline' },
                    color: 'link',
                  })}
                  params={{ skillID: skill.skillID ?? skill.name }}
                  to="/skills/$skillID"
                >
                  {skill.name}
                </Link>
                {skill.state === 'in-force' ? <SkillSwitch skill={skill} /> : null}
              </div>
              <span>{skill.description}</span>
              <span className={pageStyles.muted}>
                {place === null ? null : `${place} · `}Version {formatVersion(skill.version)}
              </span>
            </li>
          );
        })}
      </ul>
      {listed.data === undefined ? null : <AddSkill skills={skills} />}
    </main>
  );
}

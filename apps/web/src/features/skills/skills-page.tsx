import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { SearchToolbar } from '../../system/design/search-field/search-toolbar.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddSkill } from './add-skill.tsx';
import { formatSkillPlace } from './format-skill-place.ts';
import { formatVersion } from './format-version.ts';
import { SkillSwitch } from './skill-switch.tsx';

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
        [skill.name, skill.description, ...skill.coveredTools].some((text) =>
          text.toLowerCase().includes(needle),
        ),
    ),
  );

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Skills</h1>
        <AddSkill skills={listed.data?.skills} />
      </div>
      <SearchToolbar
        search={
          <SearchField
            words={query}
            onSearch={setQuery}
            label="Find a skill"
            placeholder="Search names, descriptions or tools"
          />
        }
      >
        <label
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '3',
            minHeight: '11',
            cursor: 'pointer',
            textStyle: 'noteStrong',
          })}
        >
          <TickBox isTicked={isAll} label="Show retired skills" onTick={setAll} />
          Show retired skills
        </label>
      </SearchToolbar>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the skills…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The skills did not load. {describeRequestError(listed.error)}{' '}
          <Pressable
            kind="plain"
            size="small"
            label="Load them again"
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          />
        </p>
      ) : null}
      {listed.isSuccess && shown.size === 0 ? (
        <p role="status" className={pageStyles.muted}>
          {needle === ''
            ? 'No active skills. Add one or show retired skills.'
            : 'No skills match your search.'}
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
                    _phone: { textStyle: 'menuPlace' },
                    minHeight: '44px',
                    display: 'inline-flex',
                    alignItems: 'center',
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
              {skill.coveredTools.length === 0 ? null : (
                <details>
                  <summary
                    className={css({
                      textStyle: 'noteStrong',
                      cursor: 'pointer',
                      paddingBlock: '2',
                    })}
                  >
                    Tools ({skill.coveredTools.length})
                  </summary>
                  <p className={pageStyles.muted}>{skill.coveredTools.join(', ')}</p>
                </details>
              )}
              <span className={pageStyles.muted}>
                {place === null ? null : `${place} · `}Version {formatVersion(skill.version)}
              </span>
            </li>
          );
        })}
      </ul>
    </main>
  );
}

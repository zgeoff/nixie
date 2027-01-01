import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { SkillFile } from './types.ts';

export interface SkillFilesFormProps {
  readonly files: readonly SkillFile[];
  readonly onChange: (files: readonly SkillFile[]) => void;
}

const box = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  fontFamily: 'mono',
  fontSize: { base: 'md', md: 'sm' },
  lineHeight: '1.6',
  padding: '3',
  width: 'full',
});

// A box for each file of a skill, with its path, and one more file on a press.
export function SkillFilesForm(props: SkillFilesFormProps): ReactNode {
  const change = (index: number, file: SkillFile) => {
    props.onChange(props.files.map((held, at) => (at === index ? file : held)));
  };

  return (
    <>
      <ul aria-label="Files" className={pageStyles.list}>
        {props.files.map((file, index) => (
          <li className={pageStyles.row} key={index}>
            <label className={pageStyles.field}>
              Path of file {index + 1}{' '}
              <input
                className={box}
                onChange={(event) => {
                  change(index, { path: event.target.value, text: file.text });
                }}
                placeholder="references/seasons.md"
                value={file.path}
              />
            </label>
            <textarea
              aria-label={`Text of ${file.path}`}
              className={box}
              onChange={(event) => {
                change(index, { path: file.path, text: event.target.value });
              }}
              placeholder={
                file.path === 'SKILL.md'
                  ? 'Describe when to use this skill and the steps to follow.'
                  : 'Paste the contents of this file.'
              }
              rows={file.path === 'SKILL.md' ? 14 : 6}
              value={file.text}
            />
            {props.files.length === 1 ? null : (
              <div className={pageStyles.actions}>
                <button
                  aria-label={`Leave out ${file.path}`}
                  className={pageStyles.button}
                  onClick={() => {
                    props.onChange(props.files.filter((_held, at) => at !== index));
                  }}
                  type="button"
                >
                  Leave out
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <button
        className={pageStyles.button}
        onClick={() => {
          props.onChange([...props.files, { path: '', text: '' }]);
        }}
        type="button"
      >
        Add a file
      </button>
    </>
  );
}

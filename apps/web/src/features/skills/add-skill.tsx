import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickWriteRefusal } from './pick-write-refusal.ts';
import { readPickedFiles } from './read-picked-files.ts';
import { SkillFilesForm } from './skill-files-form.tsx';
import type { ListedSkill, SkillFile } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';
import { WriteProblem } from './write-problem.tsx';

export interface AddSkillProps {
  readonly skills: readonly ListedSkill[];
}

interface Added {
  readonly name: string;
  readonly files: readonly SkillFile[];

  // the version of your skill that these files replace, or null for a new one
  readonly base: string | null;
}

const NO_FILES: readonly SkillFile[] = [{ path: 'SKILL.md', text: '' }];

// Adds a skill from a folder or from text you paste. nixie checks it, and the form shows every problem
// that it finds. It asks before it replaces a skill of the same name.
export function AddSkill(props: AddSkillProps): ReactNode {
  const [name, setName] = useState('');
  const [files, setFiles] = useState(NO_FILES);
  const [leftOut, setLeftOut] = useState<readonly string[]>([]);
  const [dotPaths, setDotPaths] = useState<readonly string[]>([]);

  // the version that you were asked about replacing
  const [asked, setAsked] = useState<string | null>(null);
  const press = usePress('skills.write', files);
  const readAgain = useSkillReads();

  const add = useMutation({
    mutationFn: (added: Added) =>
      runForValue(press, {
        name: added.name,
        files: [...added.files],
        ...(added.base === null ? {} : { version: added.base }),
      }),
    onSuccess: () => {
      setName('');
      setFiles(NO_FILES);
      setLeftOut([]);
      setDotPaths([]);
      setAsked(null);
    },
    onError: (error) => {
      const refusal = pickWriteRefusal(error);

      // a skill of the name came, changed or went after the page read the list
      const version = refusal.kind === 'stale' ? refusal.version : null;

      setAsked(version);
    },
    onSettled: readAgain,
  });

  const change = () => {
    setAsked(null);

    add.reset();
  };

  const takeFolder = async (picked: readonly File[]) => {
    const read = await readPickedFiles(picked);

    const taken = read.files.length === 0 ? NO_FILES : read.files;

    change();
    setFiles(taken);
    setLeftOut(read.leftOut);
    setDotPaths(read.dotPaths);
    setName(read.folder ?? name);
  };

  const trimmed = name.trim();

  // A save changes only your own skill, so the assistant's of the same name is no reason to ask.
  const current = props.skills.find(
    (skill) => skill.name === trimmed && skill.layer === 'yours' && skill.state !== 'retired',
  );

  const isBehind = props.skills.some(
    (skill) =>
      skill.name === add.data?.name && skill.layer === 'assistant' && skill.state === 'in-force',
  );

  return (
    <section aria-label="Add a skill" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Add a skill</h2>
      <label>
        Take it from a folder{' '}
        <input
          multiple
          onChange={(event) => {
            const picked = [...(event.target.files ?? [])];

            void takeFolder(picked);
          }}
          ref={(input) => {
            input?.setAttribute('webkitdirectory', '');
          }}
          type="file"
        />
      </label>
      <p className={pageStyles.muted}>Or paste its files here.</p>
      {leftOut.length === 0 ? null : (
        <p role="status">
          A skill holds only text, so {leftOut.join(', ')} {leftOut.length === 1 ? 'is' : 'are'}{' '}
          left out.
        </p>
      )}
      {dotPaths.length === 0 ? null : (
        <p role="status">
          A skill takes no file or folder whose name starts with a dot, so {dotPaths.join(', ')}{' '}
          {dotPaths.length === 1 ? 'is' : 'are'} left out.
        </p>
      )}
      <div className={pageStyles.form}>
        <label>
          Name{' '}
          <input
            onChange={(event) => {
              change();
              setName(event.target.value);
            }}
            value={name}
          />
        </label>
      </div>
      <SkillFilesForm
        files={files}
        onChange={(changed) => {
          change();
          setFiles(changed);
        }}
      />
      {asked === null ? (
        <button
          className={pageStyles.button}
          disabled={add.isPending || trimmed === ''}
          onClick={() => {
            if (current === undefined) {
              add.mutate({ name: trimmed, files, base: null });
            } else {
              setAsked(current.version);
            }
          }}
          type="button"
        >
          {add.isPending ? 'Adding…' : 'Add the skill'}
        </button>
      ) : (
        <div aria-label="Replace the skill" className={pageStyles.confirmation} role="group">
          <span>
            You have a skill named {trimmed}. Replace all its files with these? Its history keeps
            the old ones.
          </span>
          <button
            disabled={add.isPending}
            onClick={() => {
              add.mutate({ name: trimmed, files, base: asked });
            }}
            type="button"
          >
            Replace it
          </button>
          <button disabled={add.isPending} onClick={change} type="button">
            Keep it as it is
          </button>
        </div>
      )}
      <PressWait press={press} />
      {add.isSuccess ? (
        <p role="status">
          Added {add.data.name}.
          {isBehind
            ? " The assistant's skill of this name stays in front of yours until you retire it."
            : null}
        </p>
      ) : null}
      {add.isError ? <WriteProblem error={add.error} /> : null}
      {add.isError && asked === null && pickWriteRefusal(add.error).kind === 'stale' ? (
        <p role="alert">
          Your skill of this name is gone or retired now, so nothing was saved. Add it again to save
          these files.
        </p>
      ) : null}
    </section>
  );
}

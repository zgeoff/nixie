import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatVersion } from './format-version.ts';
import { pickWriteRefusal } from './pick-write-refusal.ts';
import type { PickedFiles } from './read-picked-files.ts';
import { readPickedFiles } from './read-picked-files.ts';
import { SkillFilesForm } from './skill-files-form.tsx';
import type { ListedSkill, SkillFile } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';
import { WriteProblem } from './write-problem.tsx';

export interface AddSkillProps {
  readonly isOpen?: boolean;
  readonly skills: readonly ListedSkill[];
}

interface Added {
  readonly name: string;
  readonly files: readonly SkillFile[];

  // the active version these files replace, or null when there is none
  readonly base: string | null;
}

const NO_FILES: readonly SkillFile[] = [{ path: 'SKILL.md', text: '' }];

// Adds a skill from a folder or from text you paste. nixie checks it, and the form shows every problem
// that it finds. It asks before it replaces a skill of the same name.
export function AddSkill(props: AddSkillProps): ReactNode {
  const [name, setName] = useState('');
  const [files, setFiles] = useState(NO_FILES);
  const [draftLeftOut, setLeftOut] = useState<readonly string[]>([]);
  const [draftDotPaths, setDotPaths] = useState<readonly string[]>([]);
  const [pendingFolder, setPendingFolder] = useState<PickedFiles | null>(null);
  const [folderNumber, setFolderNumber] = useState(0);
  const [isReading, setReading] = useState(false);
  const [failed, setFailed] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (props.isOpen === true) {
      nameField.current?.focus();
    }
  }, [props.isOpen]);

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
    setFailed(false);
    setAsked(null);

    add.reset();
  };

  const loadFolder = (read: PickedFiles) => {
    change();
    setFolderNumber((current) => current + 1);
    setLeftOut(read.leftOut);
    setDotPaths(read.dotPaths);
    setFiles(read.files);
    setName(read.folder ?? name);
    setPendingFolder(null);
  };

  const takeFolder = async (picked: readonly File[]) => {
    if (picked.length === 0) {
      return;
    }

    change();
    setReading(true);

    try {
      const read = await readPickedFiles(picked);

      if (read.files.length === 0) {
        setPendingFolder(read);

        return;
      }

      if (name !== '' || files !== NO_FILES) {
        setPendingFolder(read);
      } else {
        loadFolder(read);
      }
    } catch {
      setFailed(true);
    } finally {
      setReading(false);
    }
  };

  const leftOut = pendingFolder?.leftOut ?? draftLeftOut;
  const dotPaths = pendingFolder?.dotPaths ?? draftDotPaths;
  const busy = add.isPending || isReading || pendingFolder !== null;
  const trimmed = name.trim();

  const current = props.skills.find(
    (skill) => skill.name === trimmed && skill.state === 'in-force',
  );

  const isBuiltIn = current?.skillID === null;

  return (
    <section aria-label="Add a skill" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Add a skill</h2>
      <p className={pageStyles.muted}>
        Choose a folder or paste the files below. Start SKILL.md with a name and description between
        two lines of three dashes.
      </p>
      <label className={pageStyles.field}>
        Take it from a folder{' '}
        <input
          disabled={busy}
          className={css({
            minWidth: '0',
            maxWidth: 'full',
            fontSize: 'sm',
            '&::file-selector-button': {
              minHeight: '44px',
              marginRight: '3',
              backgroundColor: 'bg.slip',
              borderRadius: 'round',
              paddingInline: '4',
              color: 'text',
              cursor: 'pointer',
              textStyle: 'pressSmall',
            },
          })}
          multiple
          onChange={(event) => {
            const picked = [...(event.target.files ?? [])];

            event.target.value = '';
            void takeFolder(picked);
          }}
          ref={(input) => {
            input?.setAttribute('webkitdirectory', '');
          }}
          type="file"
        />
      </label>
      {isReading ? <p role="status">Reading files…</p> : null}
      {failed ? (
        <p role="alert">Couldn’t read the folder. Choose it again or paste the files below.</p>
      ) : null}
      {pendingFolder?.files.length === 0 ? (
        <div className={pageStyles.actions}>
          <p role="alert">No text files to import. Your draft is unchanged.</p>
          <Pressable
            kind="plain"
            size="small"
            label="Back to draft"
            onClick={() => {
              setPendingFolder(null);
            }}
          />
        </div>
      ) : null}
      {pendingFolder === null || pendingFolder.files.length === 0 ? null : (
        <div role="group" aria-label="Replace your draft" className={pageStyles.stack}>
          <p>
            Replace your unsaved draft with the files from {pendingFolder.folder ?? 'this folder'}?
          </p>
          <div className={pageStyles.actions}>
            <Pressable
              kind="plain"
              size="small"
              label="Keep my draft"
              onClick={() => {
                setPendingFolder(null);
              }}
            />
            <Pressable
              kind="sky"
              size="small"
              label="Use folder"
              onClick={() => {
                loadFolder(pendingFolder);
              }}
            />
          </div>
        </div>
      )}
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
      <fieldset disabled={busy} className={pageStyles.stack}>
        <TextField
          ref={nameField}
          label="Name"
          hint="Use the same name as in SKILL.md."
          {...(isBuiltIn
            ? { error: 'You can’t replace a built-in skill. Choose a different name.' }
            : {})}
          placeholder="planting-calendar"
          onChange={(event) => {
            change();
            setName(event.target.value);
          }}
          value={name}
        />
        <SkillFilesForm
          key={folderNumber}
          files={files}
          onChange={(changed) => {
            change();
            setFiles(changed);
          }}
        />
      </fieldset>
      {asked === null || isBuiltIn ? (
        <div className={pageStyles.actions}>
          <Pressable
            kind="sky"
            size="medium"
            label={add.isPending ? 'Adding…' : 'Add the skill'}
            disabled={busy || trimmed === '' || isBuiltIn}
            onClick={() => {
              if (current === undefined) {
                add.mutate({ name: trimmed, files, base: null });
              } else {
                setAsked(current.version);
              }
            }}
            type="button"
          />
        </div>
      ) : (
        <div aria-label="Replace the skill" className={pageStyles.stack} role="group">
          <span>
            Replace every file in {trimmed} (version {formatVersion(asked)})? You can still read the
            old files in History.
          </span>
          <div className={pageStyles.actions}>
            <Pressable
              kind="pink"
              size="medium"
              label="Replace it"
              disabled={busy}
              onClick={() => {
                add.mutate({ name: trimmed, files, base: asked });
              }}
              type="button"
            />
            <Pressable
              kind="plain"
              size="medium"
              label="Keep it as it is"
              disabled={busy}
              onClick={change}
              type="button"
            />
          </div>
        </div>
      )}
      <PressWait press={press} />
      {add.isSuccess ? <p role="status">Added {add.data.name}.</p> : null}
      {add.isError ? <WriteProblem error={add.error} /> : null}
      {add.isError && asked === null && pickWriteRefusal(add.error).kind === 'stale' ? (
        <p role="alert">
          The skill of this name is gone or retired now, so nothing was saved. Add it again to save
          these files.
        </p>
      ) : null}
    </section>
  );
}

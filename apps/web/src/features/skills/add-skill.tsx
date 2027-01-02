import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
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
  readonly skills: readonly ListedSkill[] | undefined;
}

interface Added {
  readonly name: string;
  readonly files: readonly SkillFile[];

  // the active version these files replace, or null when there is none
  readonly base: string | null;
}

const sources = [
  { label: 'Write a skill', value: 'write' },
  { label: 'Import folder', value: 'import' },
] as const;

const NO_FILES: readonly SkillFile[] = [{ path: 'SKILL.md', text: '' }];

// Adds a skill from a folder or from text you paste. nixie checks it, and the form shows every problem
// that it finds. It asks before it replaces a skill of the same name.
export function AddSkill(props: AddSkillProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const [source, setSource] = useState<'write' | 'import'>('write');
  const [name, setName] = useState('');
  const [files, setFiles] = useState(NO_FILES);
  const [draftLeftOut, setLeftOut] = useState<readonly string[]>([]);
  const [draftDotPaths, setDotPaths] = useState<readonly string[]>([]);
  const [pendingFolder, setPendingFolder] = useState<PickedFiles | null>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [isReading, setReading] = useState(false);
  const [failed, setFailed] = useState(false);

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
      setOpen(false);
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
    setLeftOut(read.leftOut);
    setDotPaths(read.dotPaths);
    setFiles(read.files);
    setName(read.folder ?? name);
    setSource('write');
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

  const omissions = (
    <>
      {leftOut.length === 0 ? null : <p role="status">Skipped {leftOut.join(', ')} (not text).</p>}
      {dotPaths.length === 0 ? null : <p role="status">Skipped {dotPaths.join(', ')} (hidden).</p>}
    </>
  );

  const busy = add.isPending || isReading || pendingFolder !== null;
  const trimmed = name.trim();

  const current = props.skills?.find(
    (skill) => skill.name === trimmed && skill.state === 'in-force',
  );

  const isBuiltIn = current?.skillID === null;

  const close = () => {
    setOpen(false);
    setSource('write');
    setPendingFolder(null);
    setAsked(null);
    setFailed(false);
  };

  const keepDraft = () => {
    setPendingFolder(null);
    setSource('write');
  };

  return (
    <>
      {add.isSuccess ? (
        <p className={css({ order: 1, width: 'full', textStyle: 'noteStrong' })} role="status">
          Added {add.data.name}.
        </p>
      ) : null}
      <Pressable
        type="button"
        kind="sky"
        size="medium"
        icon="add"
        label="Add a skill"
        disabled={props.skills === undefined || add.isPending}
        aria-haspopup="dialog"
        onClick={() => {
          add.reset();

          setOpen(true);
        }}
      />
      {isOpen ? (
        <ConfirmationDialog
          heading="Add a skill"
          size="form"
          onDismiss={add.isPending || isReading ? null : close}
        >
          <div className={pageStyles.rowHeader}>
            <fieldset disabled={busy} className={css({ minWidth: '0' })}>
              <SegmentedControl
                label="Skill source"
                options={sources}
                value={source}
                onChange={(choice) => {
                  change();
                  setPendingFolder(null);
                  setSource(choice);
                }}
              />
            </fieldset>
            <div className={css({ position: 'absolute', top: '3', insetInlineEnd: '3' })}>
              <Pressable
                kind="plain"
                shape="round"
                aria-label="Close"
                size="small"
                icon="close"
                disabled={isReading || add.isPending}
                onClick={close}
              />
            </div>
          </div>
          {source === 'import' ? (
            <>
              <div
                className={css({
                  display: 'grid',
                  justifyItems: 'center',
                  gap: '3',
                  padding: '5',
                  textAlign: 'center',
                  borderRadius: 'panel',
                  borderColor: 'border.slip',
                  borderStyle: 'dashed',
                  borderWidth: '2px',
                })}
              >
                <p>
                  Pick the folder containing <code>SKILL.md</code>. Review the files before adding
                  them.
                </p>
                <Pressable
                  kind="sky"
                  size="medium"
                  label="Choose folder"
                  disabled={busy}
                  onClick={() => {
                    folder.current?.click();
                  }}
                />
                <input
                  aria-label="Take it from a folder"
                  hidden
                  disabled={busy}
                  multiple
                  onChange={(event) => {
                    const picked = [...(event.target.files ?? [])];

                    event.target.value = '';
                    void takeFolder(picked);
                  }}
                  ref={(input) => {
                    folder.current = input;
                    input?.setAttribute('webkitdirectory', '');
                  }}
                  type="file"
                />
              </div>
              {isReading ? <p role="status">Reading files…</p> : null}
              {failed ? <p role="alert">Couldn’t read the folder. Choose it again.</p> : null}
              {pendingFolder?.files.length === 0 ? (
                <div className={pageStyles.actions}>
                  <p role="alert">No text files to import. Your draft is unchanged.</p>
                  {omissions}
                  <Pressable kind="plain" size="small" label="Back to draft" onClick={keepDraft} />
                </div>
              ) : null}
              {pendingFolder === null || pendingFolder.files.length === 0 ? null : (
                <ConfirmationDialog heading="Replace your draft?" onDismiss={keepDraft}>
                  <p>
                    Use the files from {pendingFolder.folder ?? 'this folder'} instead of your
                    unsaved draft?
                  </p>
                  {omissions}
                  <ConfirmButtons
                    disabled={false}
                    pending={false}
                    cancelLabel="Keep my draft"
                    confirmLabel="Use folder"
                    onCancel={keepDraft}
                    onConfirm={() => {
                      loadFolder(pendingFolder);
                    }}
                  />
                </ConfirmationDialog>
              )}
            </>
          ) : null}
          {pendingFolder === null && source === 'write' ? omissions : null}
          {source === 'write' ? (
            <>
              <fieldset disabled={busy} className={pageStyles.stack}>
                <TextField
                  data-dialog-focus=""
                  label="Name"
                  hint="Match the name in SKILL.md."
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
                <ConfirmationDialog heading="Replace the skill?" onDismiss={busy ? null : change}>
                  <div aria-label="Replace the skill" className={pageStyles.stack} role="group">
                    <span>
                      Replace every file in {trimmed} (version {formatVersion(asked)})? You can
                      still read the old files in History.
                    </span>
                    <ConfirmButtons
                      cancelLabel="Keep it as it is"
                      confirmLabel="Replace it"
                      disabled={busy}
                      pending={add.isPending}
                      onConfirm={() => {
                        add.mutate({ name: trimmed, files, base: asked });
                      }}
                      onCancel={change}
                    />
                  </div>
                  <PressWait press={press} />
                </ConfirmationDialog>
              )}
              {asked === null ? <PressWait press={press} /> : null}
              {add.isError ? <WriteProblem error={add.error} /> : null}
              {add.isError && asked === null && pickWriteRefusal(add.error).kind === 'stale' ? (
                <p role="alert">
                  The skill of this name is gone or retired now, so nothing was saved. Add it again
                  to save these files.
                </p>
              ) : null}
            </>
          ) : null}
        </ConfirmationDialog>
      ) : null}
    </>
  );
}

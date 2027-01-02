import {
  ConfirmDialog,
  FormDialog,
  Inline,
  Loading,
  Notice,
  Pressable,
  SegmentedControl,
  Stack,
  TextField,
} from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { formatVersion } from './format-version.ts';
import { pickWriteRefusal } from './pick-write-refusal.ts';
import type { PickedFiles } from './read-picked-files.ts';
import { readPickedFiles } from './read-picked-files.ts';
import { SkillFilesForm } from './skill-files-form.tsx';
import type { ListedSkill, SkillFile } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';
import { WriteProblem } from './write-problem.tsx';

interface AddSkillProps {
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

  const isBusy = add.isPending || isReading || pendingFolder !== null;
  const isSending = add.isPending && press.openSheet === null;
  const trimmed = name.trim();

  const current = props.skills?.find(
    (skill) => skill.name === trimmed && skill.state === 'in-force',
  );

  const isBuiltIn = current?.skillID === null;

  // the list can be older than the version that nixie says it holds
  const replaced = current?.version === asked ? current : undefined;
  const isGone = add.isError && asked === null && pickWriteRefusal(add.error).kind === 'stale';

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
      {add.isSuccess ? <p role="status">Added {add.data.name}.</p> : null}
      <Pressable
        aria-haspopup="dialog"
        disabled={props.skills === undefined || add.isPending}
        icon="add"
        kind="sky"
        label="Add a skill"
        onClick={() => {
          add.reset();

          setOpen(true);
        }}
        size="medium"
      />
      {isOpen ? (
        <FormDialog
          canSubmit={source === 'write' && !isBusy && trimmed !== '' && !isBuiltIn}
          cancelLabel="Close"
          heading="Add a skill"
          isPending={isSending || isReading}
          onClose={close}
          onSubmit={() => {
            if (current === undefined) {
              add.mutate({ name: trimmed, files, base: null });
            } else {
              setAsked(current.version);
            }
          }}
          status={
            <>
              {asked === null ? <PressWait press={press} /> : null}
              {add.isError ? <WriteProblem error={add.error} /> : null}
              {isGone ? (
                <p role="alert">
                  The skill of this name is gone or retired now, so nothing was saved. Add it again
                  to save these files.
                </p>
              ) : null}
            </>
          }
          submitLabel={add.isPending ? 'Adding…' : 'Add the skill'}
        >
          <SegmentedControl
            isDisabled={isBusy}
            label="Skill source"
            onChange={(choice) => {
              change();
              setPendingFolder(null);
              setSource(choice);
            }}
            options={sources}
            value={source}
          />
          {source === 'import' ? (
            <>
              <p>
                Pick the folder containing <code>SKILL.md</code>. Review the files before adding
                them.
              </p>
              <Inline>
                <Pressable
                  disabled={isBusy}
                  kind="plain"
                  label="Choose folder"
                  onClick={() => {
                    folder.current?.click();
                  }}
                  size="medium"
                />
              </Inline>
              <input
                aria-label="Take it from a folder"
                disabled={isBusy}
                hidden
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
              {isReading ? <Loading>Reading files…</Loading> : null}
              {failed ? <p role="alert">Couldn’t read the folder. Choose it again.</p> : null}
              {pendingFolder?.files.length === 0 ? (
                <Notice
                  action={
                    <Pressable
                      kind="plain"
                      label="Back to draft"
                      onClick={keepDraft}
                      size="small"
                    />
                  }
                  tone="yellow"
                >
                  <p role="alert">No text files to import. Your draft is unchanged.</p>
                  {omissions}
                </Notice>
              ) : null}
            </>
          ) : (
            <>
              {omissions}
              <fieldset disabled={isBusy}>
                <Stack>
                  <TextField
                    data-dialog-focus=""
                    error={
                      isBuiltIn
                        ? 'You can’t replace a built-in skill. Choose a different name.'
                        : undefined
                    }
                    hint="Match the name in SKILL.md."
                    label="Name"
                    onChange={(event) => {
                      change();
                      setName(event.target.value);
                    }}
                    placeholder="planting-calendar"
                    value={name}
                  />
                  <SkillFilesForm
                    files={files}
                    onChange={(changed) => {
                      change();
                      setFiles(changed);
                    }}
                  />
                </Stack>
              </fieldset>
            </>
          )}
        </FormDialog>
      ) : null}
      {pendingFolder === null || pendingFolder.files.length === 0 ? null : (
        <ConfirmDialog
          cancelLabel="Keep my draft"
          confirmLabel="Use folder"
          heading="Replace your draft?"
          isPending={false}
          onCancel={keepDraft}
          onConfirm={() => {
            loadFolder(pendingFolder);
          }}
        >
          <p>
            Use the files from {pendingFolder.folder ?? 'this folder'} instead of your unsaved
            draft?
          </p>
          {omissions}
        </ConfirmDialog>
      )}
      {asked === null || isBuiltIn ? null : (
        <ConfirmDialog
          cancelLabel="Keep it as it is"
          confirmLabel="Replace it"
          heading="Replace the skill?"
          isDisabled={isBusy}
          isPending={isSending}
          onCancel={change}
          onConfirm={() => {
            add.mutate({ name: trimmed, files, base: asked });
          }}
          status={<PressWait press={press} />}
        >
          Replace every file in {trimmed}
          {replaced === undefined ? null : ` (version ${formatVersion(replaced)})`}? You can still
          read the old files in History.
        </ConfirmDialog>
      )}
    </>
  );
}

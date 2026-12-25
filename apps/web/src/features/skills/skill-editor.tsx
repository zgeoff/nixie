import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileChanges } from './file-changes.tsx';
import { formatVersion } from './format-version.ts';
import { SkillFilesForm } from './skill-files-form.tsx';
import { SkillFilesList } from './skill-files-list.tsx';
import type { OpenedSkill, SkillFile } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';
import { WriteProblem } from './write-problem.tsx';

interface Draft {
  // the version on the page that you started from
  readonly shown: string;

  // the version of your own skill that a save replaces, or null when you have none
  readonly base: string | null;
  readonly files: readonly SkillFile[];
}

export interface SkillEditorProps {
  // the newest version of the skill
  readonly skill: OpenedSkill;
}

// The files of a skill. You edit yours in place. The assistant's opens for editing on a press, and a
// save makes a skill of yours under its name. All files save together. When the skill changes
// meanwhile, your text stays, and the newer version shows beside it.
export function SkillEditor(props: SkillEditorProps): ReactNode {
  const skill = props.skill;
  const nixie = useNixieClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const press = usePress('skills.write', draft);
  const readAgain = useSkillReads();
  const listed = useQuery(buildOperationQuery(nixie, 'skills.list', {}));

  const save = useMutation({
    mutationFn: (saved: Draft) =>
      runForValue(press, {
        name: skill.name,
        files: [...saved.files],
        ...(saved.base === null ? {} : { version: saved.base }),
      }),

    // The page holds the saved version before the draft goes, so the old text never shows again.
    onSuccess: async () => {
      await readAgain();

      setDraft(null);
    },
    onError: readAgain,
  });

  const isYours = skill.layer === 'yours';

  const own = listed.data?.skills.find(
    (other) => other.name === skill.name && other.layer === 'yours' && other.state !== 'retired',
  );

  const base = isYours ? skill.version : (own?.version ?? null);
  const start: Draft = { shown: skill.version, base, files: skill.contents };
  const saved = save.data !== undefined && draft === null ? save.data : null;

  if (draft === null && (!isYours || skill.state === 'retired')) {
    return (
      <section aria-label="Files" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>Files</h2>
        {skill.state === 'retired' ? (
          <p className={pageStyles.muted}>Bring the skill back to edit it.</p>
        ) : (
          <>
            <p className={pageStyles.muted}>
              Your edit saves as a skill of yours under this name.
              {own === undefined
                ? ''
                : ' It replaces the one you have, whose history keeps it.'}{' '}
              The assistant's stays in front until you retire it.
            </p>
            <div className={pageStyles.actions}>
              <button
                className={pageStyles.button}
                disabled={!listed.isSuccess}
                onClick={() => {
                  save.reset();

                  setDraft(start);
                }}
                type="button"
              >
                Edit
              </button>
            </div>
          </>
        )}
        {saved === null ? null : (
          <p role="status">Saved as your own skill, version {formatVersion(saved.version)}.</p>
        )}
        <SkillFilesList files={skill.contents} label="Files" />
      </section>
    );
  }

  const files = draft?.files ?? skill.contents;
  const isStuck = isYours && skill.state === 'retired';
  const hasMoved = draft !== null && draft.shown !== skill.version;

  // The page can read your own save before the save ends.
  const isBehind =
    draft !== null && !isStuck && !save.isPending && (hasMoved || draft.base !== base);

  return (
    <section aria-label="Edit the skill" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Files</h2>
      {skill.state === 'stood-in-for' ? (
        <p className={pageStyles.muted}>
          The assistant's skill of this name stays in front of yours until you retire it.
        </p>
      ) : null}
      <SkillFilesForm
        files={files}
        onChange={(changed) => {
          save.reset();

          setDraft({ ...(draft ?? start), files: changed });
        }}
      />
      {isStuck ? (
        <p role="alert">
          This skill is retired now. Bring it back to save your text, which stays until you leave
          the page.
        </p>
      ) : null}
      {isBehind ? (
        <div aria-label="A newer version" className={pageStyles.stack} role="group">
          <p role="alert">
            {hasMoved
              ? `The skill changed to version ${formatVersion(skill.version)} while you edited.`
              : 'Your own skill of this name changed while you edited.'}{' '}
            Your text is kept. This is how it differs:
          </p>
          <FileChanges
            after={files}
            before={hasMoved ? skill.contents : (skill.yours ?? [])}
            label="Your text beside it"
          />
          <div className={pageStyles.actions}>
            <button
              className={pageStyles.button}
              disabled={save.isPending}
              onClick={() => {
                const rebased = { ...start, files };

                setDraft(rebased);

                save.mutate(rebased);
              }}
              type="button"
            >
              {isYours ? 'Save yours over it' : 'Save yours'}
            </button>
            <button
              className={pageStyles.button}
              disabled={save.isPending}
              onClick={() => {
                save.reset();

                setDraft(null);
              }}
              type="button"
            >
              Take the new version
            </button>
          </div>
        </div>
      ) : null}
      {draft === null || isBehind || isStuck ? null : (
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
            disabled={save.isPending}
            onClick={() => {
              save.mutate(draft);
            }}
            type="button"
          >
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
          <button
            className={pageStyles.button}
            disabled={save.isPending}
            onClick={() => {
              save.reset();

              setDraft(null);
            }}
            type="button"
          >
            Drop your changes
          </button>
        </div>
      )}
      <PressWait press={press} />
      {saved?.version === skill.version ? (
        <p role="status">Saved as version {formatVersion(saved.version)}.</p>
      ) : null}
      {save.isError ? <WriteProblem error={save.error} /> : null}
    </section>
  );
}

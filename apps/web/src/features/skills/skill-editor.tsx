import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { FileChanges } from './file-changes.tsx';
import { formatVersion } from './format-version.ts';
import { SkillFilesForm } from './skill-files-form.tsx';
import { SkillFilesList } from './skill-files-list.tsx';
import type { OpenedSkill, SkillFile } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';
import { WriteProblem } from './write-problem.tsx';

interface Draft {
  readonly base: string;
  readonly files: readonly SkillFile[];
}

export interface SkillEditorProps {
  // the newest version of the skill
  readonly skill: OpenedSkill;
}

// Keep the draft beside the newer version when someone saves while you edit.
export function SkillEditor(props: SkillEditorProps): ReactNode {
  const skill = props.skill;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isReviewing, setReviewing] = useState(false);
  const press = usePress('skills.write', draft);
  const readAgain = useSkillReads();

  const save = useMutation({
    mutationFn: (saved: Draft) =>
      runForValue(press, {
        name: skill.name,
        files: [...saved.files],
        version: saved.base,
      }),

    // The page holds the saved version before the draft goes, so the old text never shows again.
    onSuccess: async () => {
      await readAgain();

      setReviewing(false);
      setDraft(null);
    },
    onError: readAgain,
  });

  const start: Draft = { base: skill.version, files: skill.contents };
  const saved = save.data !== undefined && draft === null ? save.data : null;

  if (draft === null && skill.state === 'retired') {
    return (
      <section aria-label="Files" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>Files</h2>
        <p className={pageStyles.muted}>Bring the skill back to edit it.</p>
        <SkillFilesList files={skill.contents} label="Files" />
      </section>
    );
  }

  const files = draft?.files ?? skill.contents;
  const isStuck = skill.state === 'retired';
  const isBehind = draft !== null && !isStuck && !save.isPending && draft.base !== skill.version;

  return (
    <section aria-label="Edit the skill" className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>Files</h2>
        {draft === null ? null : <span className={pageStyles.muted}>Unsaved changes</span>}
      </div>
      <fieldset className={pageStyles.stack} disabled={save.isPending}>
        <SkillFilesForm
          files={files}
          onChange={(changed) => {
            save.reset();

            setReviewing(false);
            setDraft({ ...(draft ?? start), files: changed });
          }}
        />
      </fieldset>
      {isStuck ? (
        <p role="alert">
          This skill is retired now. Bring it back to save your text, which stays until you leave
          the page.
        </p>
      ) : null}
      {isBehind ? (
        <div aria-label="A newer version" className={pageStyles.stack} role="group">
          <p role="alert">
            The skill changed to version {formatVersion(skill.version)} while you edited. Your text
            is kept. Review the changes before saving.
          </p>
          <FileChanges after={files} before={skill.contents} label="Your text beside it" />
          <div className={pageStyles.actions}>
            <Pressable
              kind="pink"
              size="medium"
              label="Save yours over it"
              disabled={save.isPending}
              onClick={() => {
                const rebased = { ...start, files };

                setDraft(rebased);

                save.mutate(rebased);
              }}
              type="button"
            />
            <Pressable
              size="medium"
              kind="plain"
              label="Take the new version"
              disabled={save.isPending}
              onClick={() => {
                save.reset();

                setReviewing(false);
                setDraft(null);
              }}
              type="button"
            />
          </div>
        </div>
      ) : null}
      {draft === null || isBehind || isStuck ? null : (
        <>
          <div className={pageStyles.actions}>
            <Pressable
              kind="sky"
              size="medium"
              label={save.isPending ? 'Saving…' : 'Save'}
              disabled={save.isPending}
              onClick={() => {
                save.mutate(draft);
              }}
              type="button"
            />
            <Pressable
              kind="plain"
              size="medium"
              label={isReviewing ? 'Hide changes' : 'Review changes'}
              aria-expanded={isReviewing}
              onClick={() => {
                setReviewing(!isReviewing);
              }}
            />
            <Pressable
              kind="plain"
              size="medium"
              label="Drop your changes"
              disabled={save.isPending}
              onClick={() => {
                save.reset();

                setReviewing(false);
                setDraft(null);
              }}
              type="button"
            />
          </div>
          {isReviewing ? (
            <FileChanges before={skill.contents} after={files} label="Unsaved changes" />
          ) : null}
        </>
      )}
      <PressWait press={press} />
      {saved?.version === skill.version ? (
        <p role="status">Saved as version {formatVersion(saved.version)}.</p>
      ) : null}
      {save.isError ? <WriteProblem error={save.error} /> : null}
    </section>
  );
}

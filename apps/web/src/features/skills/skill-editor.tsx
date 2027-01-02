import { Inline, Notice, Pressable, Section, Stack } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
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

interface SkillEditorProps {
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
      <Section title="Files">
        <p>Bring the skill back to edit it.</p>
        <SkillFilesList files={skill.contents} label="Files" />
      </Section>
    );
  }

  const files = draft?.files ?? skill.contents;
  const isStuck = skill.state === 'retired';
  const isBehind = draft !== null && !isStuck && !save.isPending && draft.base !== skill.version;

  const drop = () => {
    save.reset();

    setReviewing(false);
    setDraft(null);
  };

  return (
    <Section detail={draft === null ? null : 'Unsaved changes'} title="Files">
      <fieldset disabled={save.isPending}>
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
        <Notice tone="pink">
          <p role="alert">
            This skill is retired now. Bring it back to save your text, which stays until you leave
            the page.
          </p>
        </Notice>
      ) : null}
      {isBehind ? (
        <Stack aria-label="A newer version" role="group">
          <Notice tone="pink">
            <p role="alert">
              The skill changed to version {formatVersion(skill.version)} while you edited. Your
              text is kept. Review the changes before saving.
            </p>
          </Notice>
          <FileChanges after={files} before={skill.contents} label="Your text beside it" />
          <Inline>
            <Pressable
              disabled={save.isPending}
              kind="sky"
              label="Save yours over it"
              onClick={() => {
                const rebased = { ...start, files };

                setDraft(rebased);

                save.mutate(rebased);
              }}
              size="medium"
            />
            <Pressable
              disabled={save.isPending}
              kind="plain"
              label="Take the new version"
              onClick={drop}
              size="medium"
            />
          </Inline>
        </Stack>
      ) : null}
      {draft === null || isBehind || isStuck ? null : (
        <>
          <Inline>
            <Pressable
              disabled={save.isPending}
              kind="sky"
              label={save.isPending ? 'Saving…' : 'Save'}
              onClick={() => {
                save.mutate(draft);
              }}
              size="medium"
            />
            <Pressable
              aria-expanded={isReviewing}
              kind="plain"
              label={isReviewing ? 'Hide changes' : 'Review changes'}
              onClick={() => {
                setReviewing(!isReviewing);
              }}
              size="medium"
            />
            <Pressable
              disabled={save.isPending}
              kind="plain"
              label="Drop your changes"
              onClick={drop}
              size="medium"
            />
          </Inline>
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
    </Section>
  );
}

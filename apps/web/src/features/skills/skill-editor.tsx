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
import type { OpenedSkill, SkillFile } from './types.ts';
import { useSkillReads } from './use-skill-reads.ts';
import { WriteProblem } from './write-problem.tsx';

interface Draft {
  // the version that you started from
  readonly base: string;
  readonly files: readonly SkillFile[];
}

export interface SkillEditorProps {
  // the newest version of the skill
  readonly skill: OpenedSkill;
}

// Edits the files of the skill in force, and saves them together. When the skill changes meanwhile,
// your text stays, and the newer version shows beside it.
export function SkillEditor(props: SkillEditorProps): ReactNode {
  const skill = props.skill;
  const nixie = useNixieClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const press = usePress('skills.write', draft);
  const readAgain = useSkillReads();
  const listed = useQuery(buildOperationQuery(nixie, 'skills.list', {}));

  const save = useMutation({
    mutationFn: (saved: Draft) =>
      runForValue(press, { name: skill.name, version: saved.base, files: [...saved.files] }),

    // The page holds the saved version before the draft goes, so the old text never shows again.
    onSuccess: async () => {
      await readAgain();

      setDraft(null);
    },
    onError: readAgain,
  });

  const front = listed.data?.skills.find(
    (other) => other.name === skill.name && other.state === 'in-force',
  );

  if (skill.state !== 'in-force' && draft === null) {
    return null;
  }

  const files = draft?.files ?? skill.contents;
  const isInForce = skill.state === 'in-force';

  // The page can read your own save before the save ends.
  const isBehind = draft !== null && isInForce && !save.isPending && draft.base !== skill.version;

  return (
    <section aria-label="Edit the skill" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Files</h2>
      <SkillFilesForm
        files={files}
        onChange={(changed) => {
          save.reset();

          setDraft({ base: draft?.base ?? skill.version, files: changed });
        }}
      />
      {isInForce ? null : (
        <p role="alert">
          {front === undefined
            ? 'This skill is no longer in force, so your text can not be saved here. It stays until you leave the page.'
            : 'Another skill of this name is now in force, so your text can not be saved here. It stays until you leave the page.'}
        </p>
      )}
      {isBehind ? (
        <div aria-label="A newer version" className={pageStyles.stack} role="group">
          <p role="alert">
            The skill changed to version {formatVersion(skill.version)} while you edited. Your text
            is kept. This is what saving it would change:
          </p>
          <FileChanges after={files} before={skill.contents} label="Your text beside it" />
          <div className={pageStyles.actions}>
            <button
              className={pageStyles.button}
              disabled={save.isPending}
              onClick={() => {
                const rebased = { base: skill.version, files };

                setDraft(rebased);

                save.mutate(rebased);
              }}
              type="button"
            >
              Save yours over it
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
      {draft === null || isBehind || !isInForce ? null : (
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
      {save.data?.version === skill.version && draft === null ? (
        <p role="status">Saved as version {formatVersion(save.data.version)}.</p>
      ) : null}
      {save.isError ? <WriteProblem error={save.error} /> : null}
    </section>
  );
}

import {
  ConfirmDialog,
  Inline,
  Pressable,
  Select,
  Stack,
  TextArea,
  TextField,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { SkillFile } from './types.ts';

interface SkillFilesFormProps {
  readonly files: readonly SkillFile[];
  readonly onChange: (files: readonly SkillFile[]) => void;
}

// Keep all files in one draft, including the files that aren't on screen.
export function SkillFilesForm(props: SkillFilesFormProps): ReactNode {
  const [selected, setSelected] = useState({ path: 'SKILL.md', index: 0 });
  const [omitting, setOmitting] = useState<SkillFile | null>(null);
  const path = useRef<HTMLInputElement>(null);
  const added = useRef(false);

  // Use the slot to distinguish duplicate paths while typing, and the path after a save reorders the files.
  const index =
    props.files[selected.index]?.path === selected.path
      ? selected.index
      : Math.max(
          0,
          props.files.findIndex((item) => item.path === selected.path),
        );

  const file = props.files[index];
  const isMain = file?.path === 'SKILL.md';
  const name = file === undefined || file.path === '' ? `file ${index + 1}` : file.path;

  useLayoutEffect(() => {
    if (added.current) {
      path.current?.focus();
      added.current = false;
    }
  }, [props.files]);

  const change = (next: SkillFile) => {
    setSelected({ path: next.path, index });

    props.onChange(props.files.map((held, at) => (at === index ? next : held)));
  };

  const isOnly = props.files.length < 2;

  const close = () => {
    setOmitting(null);
  };

  return (
    <Stack>
      {isOnly ? null : (
        <Select
          label="File"
          onChange={(event) => {
            const at = Number(event.target.value);

            setSelected({ path: props.files[at]?.path ?? '', index: at });
          }}
          value={index}
        >
          {props.files.map((entry, at) => (
            <option key={at} value={at}>
              {entry.path || `New file ${at + 1}`}
            </option>
          ))}
        </Select>
      )}
      {file === undefined ? null : (
        <>
          <TextField
            label={isOnly ? 'File path' : `Path of file ${index + 1}`}
            onChange={(event) => {
              change({ path: event.target.value, text: file.text });
            }}
            placeholder="references/seasons.md"
            ref={path}
            value={file.path}
          />
          <TextArea
            font="code"
            label={`Text of ${name}`}
            onChange={(event) => {
              change({ path: file.path, text: event.target.value });
            }}
            placeholder={
              isMain
                ? '---\nname: planting-calendar\ndescription: Plan what to sow each month.\n---\nCheck the season before choosing seeds.'
                : 'Paste the contents of this file.'
            }
            rows={isMain ? 10 : 6}
            spellCheck={false}
            value={file.text}
          />
        </>
      )}
      <Inline>
        <Pressable
          icon="add"
          kind="plain"
          label="Add a file"
          onClick={() => {
            added.current = true;

            setSelected({ path: '', index: props.files.length });

            props.onChange([...props.files, { path: '', text: '' }]);
          }}
          size="small"
        />
        {isOnly || file === undefined ? null : (
          <Pressable
            aria-label={`Leave out ${name}`}
            kind="plain"
            label="Leave out"
            onClick={() => {
              setOmitting(file);
            }}
            size="small"
          />
        )}
      </Inline>
      {omitting !== null && omitting === file ? (
        <ConfirmDialog
          cancelLabel="Keep file"
          confirmLabel="Leave it out"
          heading={`Leave out ${name}?`}
          isPending={false}
          onCancel={close}
          onConfirm={() => {
            close();

            const previous = index === 0 ? 1 : index - 1;

            setSelected({
              path: props.files[previous]?.path ?? '',
              index: Math.max(0, index - 1),
            });

            props.onChange(props.files.filter((_held, at) => at !== index));

            added.current = true;
          }}
        >
          This removes the file from the draft.
        </ConfirmDialog>
      ) : null}
    </Stack>
  );
}

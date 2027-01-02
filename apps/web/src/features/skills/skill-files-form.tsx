import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { SkillFile } from './types.ts';

export interface SkillFilesFormProps {
  readonly files: readonly SkillFile[];
  readonly onChange: (files: readonly SkillFile[]) => void;
}

const box = css({
  borderColor: 'border.slip',
  backgroundColor: 'canvas',
  borderRadius: 'panelField',
  minWidth: '0',
  borderWidth: '1px',
  fontFamily: 'mono',
  fontSize: { base: 'md', md: 'sm' },
  lineHeight: '1.6',
  padding: '3',
  width: 'full',
});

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
    setOmitting(null);
    setSelected({ path: next.path, index });

    props.onChange(props.files.map((held, at) => (at === index ? next : held)));
  };

  const pathControl =
    file === undefined ? null : (
      <label className={pageStyles.field}>
        {props.files.length === 1 ? 'File path' : `Path of file ${index + 1}`}
        <input
          ref={path}
          className={box}
          onChange={(event) => {
            change({ path: event.target.value, text: file.text });
          }}
          placeholder="references/seasons.md"
          value={file.path}
        />
      </label>
    );

  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '3',
        minWidth: '0',
      })}
    >
      <div
        className={css({
          display: 'flex',
          alignItems: 'end',
          gap: '3',
          flexWrap: 'wrap',
          minWidth: '0',
        })}
      >
        {props.files.length < 2 ? (
          <div className={css({ flex: '1 1 10rem', minWidth: '0' })}>{pathControl}</div>
        ) : (
          <label
            className={css({
              flex: '1 1 14rem',
              minWidth: '0',
              textStyle: 'noteStrong',
              display: 'grid',
              gap: '1',
            })}
          >
            File
            <select
              aria-label="File"
              className={pageStyles.select}
              value={index}
              onChange={(event) => {
                setOmitting(null);

                const at = Number(event.target.value);

                setSelected({ path: props.files[at]?.path ?? '', index: at });
              }}
            >
              {props.files.map((entry, at) => (
                <option key={at} value={at}>
                  {entry.path || `New file ${at + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
        <Pressable
          kind="plain"
          size="small"
          icon="add"
          label="Add a file"
          onClick={() => {
            added.current = true;

            setOmitting(null);
            setSelected({ path: '', index: props.files.length });

            props.onChange([...props.files, { path: '', text: '' }]);
          }}
        />
      </div>
      {file === undefined ? null : (
        <>
          {props.files.length < 2 ? null : pathControl}
          <textarea
            aria-label={`Text of ${name}`}
            className={box}
            spellCheck={false}
            onChange={(event) => {
              change({ path: file.path, text: event.target.value });
            }}
            placeholder={
              isMain
                ? '---\nname: planting-calendar\ndescription: Plan what to sow each month.\n---\nCheck the season before choosing seeds.'
                : 'Paste the contents of this file.'
            }
            rows={isMain ? 10 : 6}
            value={file.text}
          />
          {props.files.length < 2 ? null : (
            <div className={pageStyles.actions}>
              <Pressable
                kind="plain"
                size="small"
                label="Leave out"
                aria-label={`Leave out ${name}`}
                onClick={() => {
                  setOmitting(file);
                }}
              />
              {omitting === file ? (
                <ConfirmationDialog
                  heading={`Leave out ${name}?`}
                  onDismiss={() => {
                    setOmitting(null);
                  }}
                >
                  <p>This removes the file from the draft.</p>
                  <ConfirmButtons
                    cancelLabel="Keep file"
                    confirmLabel="Leave it out"
                    disabled={false}
                    pending={false}
                    onCancel={() => {
                      setOmitting(null);
                    }}
                    onConfirm={() => {
                      setOmitting(null);

                      const previous = index === 0 ? 1 : index - 1;

                      setSelected({
                        path: props.files[previous]?.path ?? '',
                        index: Math.max(0, index - 1),
                      });

                      props.onChange(props.files.filter((_held, at) => at !== index));

                      added.current = true;
                    }}
                  />
                </ConfirmationDialog>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}

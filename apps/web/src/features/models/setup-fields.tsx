import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildPermission } from './build-permission.ts';
import { namePurpose } from './name-purpose.ts';
import type { SetupDraft, ShownProvider } from './types.ts';

interface SetupFieldsProps {
  readonly draft: SetupDraft;
  readonly provider: ShownProvider;
  readonly onDraft: (draft: SetupDraft) => void;
}

export function SetupFields(props: SetupFieldsProps): ReactNode {
  const draft = props.draft;
  const provider = props.provider;
  const onDraft = props.onDraft;
  const modules = useWebModules();

  return (
    <>
      <p>Choose what this account may receive. Choosing a model alone gives it no access.</p>
      {provider.purposes.map((use) => {
        const enabled = draft.allowed.includes(use.id);
        const label = namePurpose(use.id);
        const consent = `Allow ${label.toLowerCase()}`;
        const consumer = modules.find((item) => item.accountUse?.purpose === use.id)?.accountUse;
        const isText = use.id === 'conversation' || use.id === 'activity';
        const options = isText ? provider.models : use.models.map((id) => ({ id, name: id }));
        const picked = draft.choices[use.id] ?? '';

        return (
          <div
            className={css({
              display: 'grid',
              gap: '2',
              borderColor: 'border.hairline',
              borderTopWidth: '1px',
              paddingTop: '3',
            })}
            key={use.id}
          >
            <label className={pageStyles.actions}>
              <TickBox
                isTicked={enabled}
                label={consent}
                disabled={buildPermission(modules, use, '') === null}
                onTick={(checked) => {
                  onDraft({
                    ...draft,
                    allowed: checked
                      ? [...draft.allowed, use.id]
                      : draft.allowed.filter((id) => id !== use.id),
                  });
                }}
              />
              <strong>{consent}</strong>
            </label>
            <p className={pageStyles.muted}>
              {use.disclosure} {use.origin}
            </p>
            {(consumer !== undefined || isText) && options.length > 0 ? (
              <label className={pageStyles.field}>
                {label} model
                <select
                  className={pageStyles.select}
                  value={picked}
                  onChange={(event) => {
                    onDraft({
                      ...draft,
                      choices: { ...draft.choices, [use.id]: event.target.value },
                    });
                  }}
                >
                  <option value="">Leave unchanged</option>
                  {options.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {picked !== '' && consumer?.needsName === true ? (
              <TextField
                required
                maxLength={64}
                label="New profile name"
                value={draft.profile}
                onChange={(event) => {
                  onDraft({ ...draft, profile: event.target.value });
                }}
              />
            ) : null}
            {picked !== '' && !enabled ? (
              <p className={pageStyles.muted}>
                This choice will wait until you allow {label.toLowerCase()}.
              </p>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

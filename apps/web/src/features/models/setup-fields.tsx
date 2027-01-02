import { Select, Stack, TextField, TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { buildPermission } from './build-permission.ts';
import { namePurpose } from './name-purpose.ts';
import type { SetupDraft, ShownProvider } from './types.ts';

interface SetupFieldsProps {
  readonly draft: SetupDraft;
  readonly provider: ShownProvider;
  readonly onDraft: (draft: SetupDraft) => void;
}

// One box for each use, and the model to choose for it. A model alone turns nothing on.
export function SetupFields(props: SetupFieldsProps): ReactNode {
  const draft = props.draft;
  const provider = props.provider;
  const onDraft = props.onDraft;
  const modules = useWebModules();

  return (
    <Stack>
      {provider.purposes.map((use) => {
        const isAllowed = draft.allowed.includes(use.id);
        const name = namePurpose(use.id);
        const consumer = modules.find((item) => item.accountUse?.purpose === use.id)?.accountUse;
        const isText = use.id === 'conversation' || use.id === 'activity';
        const options = isText ? provider.models : use.models.map((id) => ({ id, name: id }));
        const picked = draft.choices[use.id] ?? '';

        return (
          <Stack gap="tight" key={use.id}>
            <TickRow
              detail={`${use.disclosure} ${use.origin}`}
              isDisabled={buildPermission(modules, use, '') === null}
              isTicked={isAllowed}
              label={`Allow ${name.toLowerCase()}`}
              onTick={(isTicked) => {
                onDraft({
                  ...draft,
                  allowed: isTicked
                    ? [...draft.allowed, use.id]
                    : draft.allowed.filter((id) => id !== use.id),
                });
              }}
            />
            {(consumer !== undefined || isText) && options.length > 0 ? (
              <Select
                hint={
                  picked !== '' && !isAllowed
                    ? `This waits until you allow ${name.toLowerCase()}.`
                    : null
                }
                label={`${name} model`}
                onChange={(event) => {
                  onDraft({
                    ...draft,
                    choices: { ...draft.choices, [use.id]: event.target.value },
                  });
                }}
                value={picked}
              >
                <option value="">Leave as it is</option>
                {options.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </Select>
            ) : null}
            {picked !== '' && consumer?.needsName === true ? (
              <TextField
                label="New profile name"
                maxLength={64}
                onChange={(event) => {
                  onDraft({ ...draft, profile: event.target.value });
                }}
                required
                value={draft.profile}
              />
            ) : null}
          </Stack>
        );
      })}
    </Stack>
  );
}

import { useState } from 'react';
import {
  FieldGrid,
  FormDialog,
  Pressable,
  Select,
  TextArea,
  TextField,
  TickRow,
  errorWordsStyles,
} from '../../src/index.ts';

export default function FormDialogSection() {
  const [isOpen, setIsOpen] = useState(false);
  const [isShared, setIsShared] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  return (
    <div>
      <Pressable
        kind="sky"
        label="Add a bed"
        onClick={() => {
          setHasFailed(false);
          setIsOpen(true);
        }}
        size="medium"
      />
      {isOpen ? (
        <FormDialog
          heading="Add a bed"
          isPending={false}
          onClose={() => {
            setIsOpen(false);
          }}
          onSubmit={() => {
            setHasFailed(true);
          }}
          status={
            hasFailed ? (
              <p className={errorWordsStyles} role="alert">
                The bed was not added. Check the connection, then try again.
              </p>
            ) : null
          }
          submitLabel="Add the bed"
        >
          <FieldGrid>
            <TextField label="Name" placeholder="Herb spiral" />
            <Select label="Soil">
              <option>Clay</option>
              <option>Loam</option>
            </Select>
          </FieldGrid>
          <TextField defaultValue="2" label="Length" suffix="metres" />
          <TextArea hint="Shown beside the bed." label="Note" rows={4} />
          <TickRow
            detail="Your neighbours see it on the plan."
            isTicked={isShared}
            label="Share this bed"
            onTick={setIsShared}
          />
        </FormDialog>
      ) : null}
    </div>
  );
}

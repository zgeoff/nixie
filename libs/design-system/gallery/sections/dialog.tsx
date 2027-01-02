import { useState } from 'react';
import { css } from '../../src/css.ts';
import { Dialog, ErrorNote, Pressable } from '../../src/index.ts';

const sizes = ['question', 'form', 'wide'] as const;
const row = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '3' });

const steps = [
  'Clear the bed and rake it flat.',
  'Mark each row with string.',
  'Sow at the depth on the packet.',
  'Water early in the morning, at the roots.',
];

export default function DialogSection() {
  const [size, setSize] = useState<(typeof sizes)[number] | null>(null);

  const close = () => {
    setSize(null);
  };

  return (
    <div className={row}>
      {sizes.map((each) => (
        <Pressable
          key={each}
          kind="plain"
          label={`Open a ${each} dialog`}
          onClick={() => {
            setSize(each);
          }}
          size="small"
        />
      ))}
      {size === null ? null : (
        <Dialog
          footer={<Pressable kind="sky" label="Next step" onClick={close} size="medium" />}
          heading="Sow a bed"
          onDismiss={close}
          size={size}
          status={size === 'form' ? <ErrorNote>The bed was not saved.</ErrorNote> : null}
        >
          {[1, 2, 3, 4, 5].flatMap((bed) =>
            steps.map((step) => (
              <p key={`${bed} ${step}`}>
                Bed {bed}. {step}
              </p>
            )),
          )}
        </Dialog>
      )}
    </div>
  );
}

import { css } from '../../src/css.ts';
import { TextArea } from '../../src/index.ts';

const stack = css({ display: 'flex', flexDirection: 'column', gap: '4', minWidth: '0' });

export default function TextAreaSection() {
  return (
    <div className={stack}>
      <TextArea
        defaultValue="Thin the carrots to a hand's width apart."
        hint="Shown beside the bed."
        label="Note"
        rows={3}
      />
      <TextArea
        defaultValue={'bed == "herbs"\n  && soil.moisture < 0.3'}
        error="Write one condition on each line."
        font="code"
        label="When to water"
        rows={3}
      />
      <TextArea
        defaultValue={'Basil\nThyme\nSage\nMint\nChives'}
        growsWithContent
        label="Plants, one on each line"
      />
      <TextArea
        growsWithContent
        label="What to plant next"
        placeholder="One on each line"
        rows={4}
      />
    </div>
  );
}

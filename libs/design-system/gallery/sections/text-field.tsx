import { css } from '../../src/css.ts';
import { TextField } from '../../src/index.ts';

const stack = css({ display: 'flex', flexDirection: 'column', gap: '4', minWidth: '0' });

export default function TextFieldSection() {
  return (
    <div className={stack}>
      <TextField label="Bed name" placeholder="Herb spiral" />
      <TextField defaultValue="Herbs" hint="Use the name on the sign." label="Bed name" />
      <TextField
        defaultValue="Herbs"
        error="Another bed has this name. Choose a different one."
        hint="Use the name on the sign."
        label="Bed name"
      />
      <TextField defaultValue="20" inputMode="numeric" label="Water for" suffix="minutes" />
      <TextField
        defaultValue="5"
        hint="Clear it to turn watering off."
        inputMode="numeric"
        label="Days between"
        labelPlacement="side"
      />
      <TextField defaultValue="beds.north.moisture" font="code" label="Sensor" />
      <TextField label="Find a bed" labelPlacement="hidden" placeholder="Find a bed" />
      <TextField defaultValue="Compost" disabled label="Bed you can't rename" />
    </div>
  );
}

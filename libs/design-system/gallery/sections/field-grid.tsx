import { FieldGrid, Select, TextField } from '../../src/index.ts';

export default function FieldGridSection() {
  return (
    <FieldGrid>
      <TextField label="Plant" placeholder="Runner beans" />
      <Select label="Bed">
        <option>South wall</option>
        <option>Pond</option>
      </Select>
      <TextField error="Write a number of plants." label="How many" />
    </FieldGrid>
  );
}

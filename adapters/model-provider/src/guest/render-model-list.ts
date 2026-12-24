import { listModels } from './list-models.ts';

// The text of models.json, with one model on a line, so an update of the package shows each model that
// changed.
export function renderModelList(): string {
  const lists = Object.entries(listModels()).map(([name, models]) => {
    const lines = models.map((model) => `    ${JSON.stringify(model)}`);

    return `  ${JSON.stringify(name)}: [\n${lines.join(',\n')}\n  ]`;
  });

  return `{\n${lists.join(',\n')}\n}\n`;
}

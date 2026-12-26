// Replaces nixie's version and the model's name in a transcript's status lines with marks. Each release
// changes v2's version while v1's recording keeps its own, and each half names its own scripted model.
export function maskBuildNames(text: string): string {
  return text
    .replaceAll(/(?<=^- nixie version: )\S+$/gmu, '<version>')
    .replaceAll(/(?<=^- Model: )\S+$/gmu, '<model>');
}

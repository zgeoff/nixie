export function buildFileMarksKey(moduleName: string): readonly ['file-marks', string] {
  return ['file-marks', moduleName];
}

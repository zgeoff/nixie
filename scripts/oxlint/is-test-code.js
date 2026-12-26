const testFile = /[._](?:test|spec)\.[jt]sx?$/u;

// test files and test helpers, which no production code reaches
export function isTestCode(context) {
  const filename = context.physicalFilename ?? context.filename;

  return testFile.test(filename) || filename.split(/[\\/]/u).includes('test-utils');
}

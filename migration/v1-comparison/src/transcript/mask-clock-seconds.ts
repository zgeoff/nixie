// Replaces the seconds of each time in the text, and their fraction, with a mark. v2's test clock
// runs on with the system's through each step, and no step of the script lasts a minute, so the
// hours and minutes stay the same from run to run, and the seconds don't.
export function maskClockSeconds(text: string): string {
  return text.replaceAll(/(?<!\d)(?<minutes>\d{2}:\d{2}):\d{2}(?:\.\d{1,3})?/gu, '$<minutes>:<ss>');
}

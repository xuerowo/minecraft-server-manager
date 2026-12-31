const TERMINAL_CODES =
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\^_])/g;
const COLOR_CODES = /§[0-9a-fk-orx]/gi;

export const stripTerminalCodes = (line: string): string =>
  line
    .replace(TERMINAL_CODES, '')
    .replace(/[\r\n]+$/, '')
    .replace(/^.*\r/, '');

export const stripColorCodes = (text: string): string => text.replace(COLOR_CODES, '');

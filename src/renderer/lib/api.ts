import { AppError } from '@shared/errors';
import type { CommandInput, CommandName, CommandOutput } from '@shared/ipc';

export const call = async <Name extends CommandName>(
  name: Name,
  input: CommandInput<Name>,
): Promise<CommandOutput<Name>> => {
  const result = await window.worldstead.call(name, input);
  if (!result.ok) throw new AppError(result.error.code, result.error.params);
  return result.value;
};

const answers = new Map<string, unknown>();

const serverIn = (input: unknown): string | undefined =>
  typeof input === 'object' && input !== null && 'id' in input ? String(input.id) : undefined;

const keyOf = (name: CommandName, input: unknown): string | undefined => {
  const id = serverIn(input);
  return id === undefined ? undefined : `${id}\n${name}\n${JSON.stringify(input)}`;
};

export const answerTo = <Name extends CommandName>(
  name: Name,
  input: CommandInput<Name>,
): { data?: CommandOutput<Name> } => {
  const data = answers.get(keyOf(name, input) ?? '');
  return data === undefined ? {} : { data: data as CommandOutput<Name> };
};

export const keepAnswer = <Name extends CommandName>(
  name: Name,
  input: CommandInput<Name>,
  data: CommandOutput<Name> | undefined,
): void => {
  const key = keyOf(name, input);
  if (key === undefined) return;
  if (data === undefined) answers.delete(key);
  else answers.set(key, data);
};

export const forgetAnswers = (id: string): void => {
  for (const key of answers.keys()) if (key.startsWith(`${id}\n`)) answers.delete(key);
};

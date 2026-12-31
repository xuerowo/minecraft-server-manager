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

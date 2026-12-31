import { attempt, showError } from '../../lib/store';
import { call } from '../../lib/api';

export const finishCreating = async (
  work: Promise<string>,
  onReady: (id: string) => void,
): Promise<void> => {
  try {
    const id = await work;
    onReady(id);
    await attempt(call('server.start', { id }));
  } catch (error) {
    showError(error);
  }
};

import { attempt, selectServer, showError, useStore } from '../../lib/store';
import { call } from '../../lib/api';

export const finishCreating = async (work: Promise<string>): Promise<void> => {
  const before = useStore.getState();
  try {
    const id = await work;
    const { selected, tab } = useStore.getState();
    if (selected === before.selected && tab === before.tab) selectServer(id, 'overview');
    await attempt(call('server.start', { id }));
  } catch (error) {
    showError(error);
  }
};

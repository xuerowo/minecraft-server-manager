import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { CALL_CHANNEL, EVENT_CHANNEL, type WorldsteadBridge } from '@shared/ipc';

type Listener = (payload: never) => void;

const listeners = new Map<string, Set<Listener>>();

ipcRenderer.on(EVENT_CHANNEL, (_event, name: string, payload: unknown) => {
  listeners.get(name)?.forEach(listener => listener(payload as never));
});

const bridge: WorldsteadBridge = {
  call: (name, input) =>
    ipcRenderer.invoke(CALL_CHANNEL, name, input) as ReturnType<typeof bridge.call<typeof name>>,
  on: (name, listener) => {
    const group = listeners.get(name) ?? new Set<Listener>();
    listeners.set(name, group.add(listener));
    return () => group.delete(listener);
  },
  pathOf: file => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('worldstead', bridge);

/// <reference types="vite/client" />
import type { WorldsteadBridge } from '@shared/ipc';

declare global {
  interface Window {
    readonly worldstead: WorldsteadBridge;
  }
}

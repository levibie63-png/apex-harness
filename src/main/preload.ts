import { contextBridge, ipcRenderer } from 'electron';
// The interface gets exactly two things: call a named method, and listen for events.
contextBridge.exposeInMainWorld('apex', {
  call: (method: string, params?: unknown) => ipcRenderer.invoke('apex', String(method), params),
  on: (fn: (e: unknown) => void) => { const l = (_: unknown, e: unknown) => fn(e); ipcRenderer.on('apex-event', l); return () => { ipcRenderer.off('apex-event', l); }; },
});

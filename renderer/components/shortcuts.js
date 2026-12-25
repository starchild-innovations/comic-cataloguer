import { isModalOpen } from './modal.js';

const KEY_EVENTS = {
  u: 'shortcut:upload',
  s: 'shortcut:save',
  p: 'shortcut:price',
  l: 'shortcut:listing'
};

export function initShortcuts(actions = {}) {
  if (actions.upload) document.addEventListener('shortcut:upload', actions.upload);

  window.addEventListener('keydown', (e) => {
    if (e.target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // A held key repeats; one press is one action.
    if (e.repeat) return;
    // A dialog (Settings, Dashboard, a cover) covers the comic: its keys are not for the comic.
    if (isModalOpen()) return;
    const ev = KEY_EVENTS[e.key.toLowerCase()];
    if (ev) document.dispatchEvent(new CustomEvent(ev));
  });
}

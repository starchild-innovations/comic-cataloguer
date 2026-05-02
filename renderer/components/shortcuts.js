const KEY_EVENTS = {
  u: 'shortcut:upload',
  s: 'shortcut:save',
  p: 'shortcut:price',
  l: 'shortcut:listing'
};

export function initShortcuts(actions = {}) {
  if (actions.upload) document.addEventListener('shortcut:upload', actions.upload);

  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const ev = KEY_EVENTS[e.key.toLowerCase()];
    if (ev) document.dispatchEvent(new CustomEvent(ev));
  });
}

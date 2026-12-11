const root = () => document.getElementById('modalRoot');

// Track open modals so ESC only closes the topmost
const stack = [];
let modalSeq = 0;

export function isModalOpen() { return stack.length > 0; }

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

document.addEventListener('keydown', (e) => {
  if (!stack.length) return;
  const top = stack[stack.length - 1];
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    top.close();
    return;
  }
  // Tab stays inside the open dialog.
  if (e.key === 'Tab') {
    const items = [...top.modal.querySelectorAll(FOCUSABLE)].filter(n => !n.disabled && n.offsetParent !== null);
    if (!items.length) { e.preventDefault(); top.modal.focus(); return; }
    const first = items[0], last = items[items.length - 1];
    const inside = top.modal.contains(document.activeElement);
    if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
  }
});

export function openModal({ title, body, footer, className = '', onClose, label } = {}) {
  const returnFocus = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const modal = document.createElement('div');
  modal.className = 'modal' + (className ? ' ' + className : '');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.tabIndex = -1;

  if (title) {
    const header = document.createElement('div');
    header.className = 'modal-header';
    const h = document.createElement('h2');
    h.id = `modalTitle${++modalSeq}`;
    h.textContent = title;
    modal.setAttribute('aria-labelledby', h.id);
    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn-secondary';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.addEventListener('click', close);
    header.append(h, closeBtn);
    modal.appendChild(header);
  } else {
    modal.setAttribute('aria-label', label || 'Dialog');
  }

  const bodyEl = document.createElement('div');
  bodyEl.className = 'modal-body';
  if (body instanceof Node) bodyEl.appendChild(body);
  else if (typeof body === 'string') bodyEl.textContent = body;
  modal.appendChild(bodyEl);

  if (footer instanceof Node) {
    const f = document.createElement('div');
    f.className = 'modal-footer';
    f.appendChild(footer);
    modal.appendChild(f);
  }

  backdrop.appendChild(modal);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    const i = stack.indexOf(handle);
    if (i !== -1) stack.splice(i, 1);
    backdrop.remove();
    if (typeof onClose === 'function') onClose();
    if (returnFocus && returnFocus.isConnected && typeof returnFocus.focus === 'function') returnFocus.focus();
  }

  const handle = { close, body: bodyEl, modal };
  stack.push(handle);
  root().appendChild(backdrop);
  // Focus the first control in the body (else the first button), so keyboard and
  // screen-reader users start inside the dialog.
  const firstField = bodyEl.querySelector('input, select, textarea, button, [href]');
  const target = firstField || modal.querySelector(FOCUSABLE) || modal;
  target.focus();
  return handle;
}

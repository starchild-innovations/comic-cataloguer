const root = () => document.getElementById('modalRoot');

// Track open modals so ESC only closes the topmost
const stack = [];

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !stack.length) return;
  e.preventDefault();
  e.stopPropagation();
  const top = stack[stack.length - 1];
  top.close();
});

export function openModal({ title, body, footer, className = '', onClose } = {}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const modal = document.createElement('div');
  modal.className = 'modal' + (className ? ' ' + className : '');

  if (title) {
    const header = document.createElement('div');
    header.className = 'modal-header';
    const h = document.createElement('h2');
    h.textContent = title;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn-secondary';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', close);
    header.append(h, closeBtn);
    modal.appendChild(header);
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
  }

  const handle = { close, body: bodyEl, modal };
  stack.push(handle);
  root().appendChild(backdrop);
  return handle;
}

let wrap;
function ensure() {
  if (!wrap) wrap = document.getElementById('toasts');
}

export function toast(msg, opts = {}) {
  ensure();
  const el = document.createElement('div');
  el.className = 'toast';

  const text = document.createElement('span');
  text.textContent = msg;
  el.appendChild(text);

  let progressInner;
  if (opts.progress) {
    const bar = document.createElement('div');
    bar.className = 'progress';
    progressInner = document.createElement('div');
    bar.appendChild(progressInner);
    el.appendChild(bar);
  }

  let actionResolved = false;
  if (opts.action) {
    const btn = document.createElement('button');
    btn.textContent = opts.action.label || 'Undo';
    btn.addEventListener('click', () => {
      actionResolved = true;
      try { opts.action.handler(); } catch {}
      el.remove();
    });
    el.appendChild(btn);
  }

  let timer;
  if (opts.progress) {
    let v = 0;
    timer = setInterval(() => { v = Math.min(95, v + 3); progressInner.style.width = v + '%'; }, 120);
  } else {
    const ttl = opts.ttl ?? 2500;
    timer = setTimeout(() => el.remove(), ttl);
  }

  wrap.appendChild(el);

  return {
    done: (m) => {
      if (opts.progress) {
        clearInterval(timer);
        progressInner.style.width = '100%';
        text.textContent = m;
        setTimeout(() => el.remove(), 1200);
      } else {
        text.textContent = m;
      }
    },
    update: (frac) => {
      if (progressInner) progressInner.style.width = Math.max(0, Math.min(100, frac * 100)) + '%';
    },
    dismiss: () => el.remove(),
    isResolved: () => actionResolved
  };
}

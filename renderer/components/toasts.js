let wrap;
function ensure() {
  if (!wrap) wrap = document.getElementById('toasts');
}

// Closes the notices about something (see `about` below) that no longer hold.
export function clearNotices(about) {
  ensure();
  for (const el of [...wrap.children]) if (el.dataset.about === about) el.remove();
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

  // Ends a long run after the step it is on; the notice stays and then says what was done.
  let stopBtn;
  if (opts.onStop) {
    stopBtn = document.createElement('button');
    stopBtn.textContent = 'Stop';
    stopBtn.addEventListener('click', () => {
      stopBtn.disabled = true;
      stopBtn.textContent = 'Stopping…';
      opts.onStop();
    });
    el.appendChild(stopBtn);
  }

  let actionResolved = false;
  if (opts.action) {
    const btn = document.createElement('button');
    btn.textContent = opts.action.label || 'Undo';
    btn.addEventListener('click', () => {
      actionResolved = true;
      // An async handler that fails (no connection, server error) says so.
      Promise.resolve()
        .then(() => opts.action.handler())
        .catch((err) => toast(`That did not work: ${(err && err.message) || 'no response from the app'}`, { sticky: true }));
      el.remove();
    });
    el.appendChild(btn);
  }

  // A failure stays until it is closed, so there is time to read why.
  function makeSticky(isError = true) {
    if (el.querySelector('.toast-close')) return;
    if (isError) el.classList.add('toast-error');
    el.setAttribute('role', isError ? 'alert' : 'status');
    const close = document.createElement('button');
    close.className = 'toast-close';
    close.textContent = 'Close';
    close.addEventListener('click', () => el.remove());
    el.appendChild(close);
  }

  let timer;
  if (opts.sticky || opts.keep) {
    // keep: a notice that stays like a failure does, without looking like one.
    makeSticky(!!opts.sticky);
  } else if (opts.progress) {
    let v = 0;
    timer = setInterval(() => { v = Math.min(95, v + 3); progressInner.style.width = v + '%'; }, 120);
  } else {
    const ttl = opts.ttl ?? 2500;
    timer = setTimeout(() => el.remove(), ttl);
  }

  wrap.appendChild(el);

  return {
    // done(message, { sticky: true }) keeps a failure on screen until closed.
    done: (m, doneOpts = {}) => {
      if (doneOpts.about) el.dataset.about = doneOpts.about;
      if (stopBtn) stopBtn.remove();
      if (opts.progress) {
        clearInterval(timer);
        progressInner.style.width = '100%';
        text.textContent = m;
        if (doneOpts.sticky || doneOpts.keep) makeSticky(!!doneOpts.sticky);
        else setTimeout(() => el.remove(), 1200);
      } else {
        text.textContent = m;
        if (doneOpts.sticky) { clearTimeout(timer); makeSticky(); }
      }
    },
    update: (frac, label) => {
      if (label) text.textContent = label;
      clearInterval(timer);   // real progress replaces the made-up kind
      if (progressInner) progressInner.style.width = Math.max(0, Math.min(100, frac * 100)) + '%';
    },
    dismiss: () => el.remove(),
    isResolved: () => actionResolved
  };
}

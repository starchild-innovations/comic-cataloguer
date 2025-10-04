
let wrap;
function ensure(){
  if (!wrap){ wrap = document.getElementById('toasts'); }
}
export function toast(msg, opts={}){
  ensure();
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `${msg}${opts.progress ? '<div class="progress"><div></div></div>':''}`;
  wrap.appendChild(el);
  let p;
  if (opts.progress){
    const bar = el.querySelector('.progress > div');
    let v = 0; const timer = setInterval(()=>{ v = Math.min(95, v + 3); bar.style.width = v + '%'; }, 120);
    p = {
      done:(m)=>{ clearInterval(timer); bar.style.width = '100%'; el.firstChild.nodeValue = m; setTimeout(()=>el.remove(), 1500); }
    };
  }
  setTimeout(()=>{ if (!opts.progress) el.remove(); }, 2500);
  return p || { done:()=>{} };
}

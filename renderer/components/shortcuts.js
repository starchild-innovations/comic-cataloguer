
export function initShortcuts(actions){
  window.addEventListener('keydown', (e)=>{
    if (e.target && ['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)) return;
    if (e.key.toLowerCase() === 'u') actions.upload && actions.upload();
  });
}

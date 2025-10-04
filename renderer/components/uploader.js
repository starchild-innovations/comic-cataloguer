
import { uploadFiles } from './api.js';
import { toast } from './toasts.js';

export function initUploader(onDone){
  const input = document.getElementById('fileInput');
  input.addEventListener('change', async (e)=>{
    const files = e.target.files;
    if (!files?.length) return;
    const t = toast(`Importing ${files.length}…`, { progress: true });
    const res = await uploadFiles(files);
    t.done(res.ok ? `Imported ${res.data.length}` : 'Import failed');
    input.value = '';
    onDone && onDone();
  });
}

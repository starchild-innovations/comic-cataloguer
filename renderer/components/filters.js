
export function initFilters(onChange){
  const el = document.getElementById('filtersPanel');
  el.innerHTML = `
    <h3 style="margin:6px 0 12px 4px;">Filters</h3>
    <div class="field">
      <div class="label">Publisher</div>
      <select class="input" id="fPublisher">
        <option value="">Any</option>
        <option>Marvel</option>
        <option>DC</option>
        <option>Image</option>
        <option>IDW</option>
        <option>Dark Horse</option>
      </select>
    </div>
    <div class="row">
      <div class="field"><div class="label">Year min</div><input class="input" id="fYearMin" placeholder="1970" /></div>
      <div class="field"><div class="label">Year max</div><input class="input" id="fYearMax" placeholder="2025" /></div>
    </div>
    <div class="field"><div class="label">Characters (comma)</div><input class="input" id="fChars" placeholder="Spider-Man,Batman" /></div>
    <div class="field"><div class="label">Status</div>
      <select class="input" id="fStatus">
        <option value="">Any</option>
        <option>new</option>
        <option>enriched</option>
        <option>priced</option>
        <option>ready</option>
        <option>listed</option>
      </select>
    </div>
    <button id="applyFilters">Apply</button>
  `;
  el.querySelector('#applyFilters').onclick = () => {
    const publisher = el.querySelector('#fPublisher').value || undefined;
    const yearMin = el.querySelector('#fYearMin').value || undefined;
    const yearMax = el.querySelector('#fYearMax').value || undefined;
    const characters = el.querySelector('#fChars').value || undefined;
    const status = el.querySelector('#fStatus').value || undefined;
    const params = { publisher, yearMin, yearMax, characters, status };
    Object.keys(params).forEach(k => params[k] === undefined && delete params[k]);
    onChange(params);
  };
}

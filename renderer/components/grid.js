// renderer/components/grid.js
let gridEl;

export function initGrid() {
  gridEl = document.getElementById('grid');
}

function fallbackThumbDataURI() {
  var svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="320">' +
    '<rect width="100%" height="100%" fill="#0b1220"/>' +
    '<text x="50%" y="50%" fill="#9ca3af" font-size="20" text-anchor="middle" dominant-baseline="middle">No image</text>' +
    '</svg>';
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

export function renderGrid(items, onSelect, onAction) {
  if (!gridEl) return;
  gridEl.innerHTML = '';
  if (!Array.isArray(items)) return;

  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};

    var el = document.createElement('div');
    el.className = 'card';

    // Correct HTTP URL: /api/file/:id/thumb (NOT the filesystem path)
    var img = document.createElement('img');
    img.className = 'thumb';
    var thumbUrl = it && it._id ? '/api/file/' + it._id + '/thumb' : fallbackThumbDataURI();
    img.src = thumbUrl;
    img.alt = 'thumb';
    img.onerror = function () {
      // if the HTTP fetch 404s or fails, show fallback instead of a broken image
      if (img.src.indexOf('/api/file/') !== -1) img.src = fallbackThumbDataURI();
    };

    var quickDiv = document.createElement('div');
    quickDiv.className = 'quick';

    var enrichBtn = document.createElement('button');
    enrichBtn.setAttribute('data-act', 'enrich');
    enrichBtn.textContent = 'Enrich';

    var priceBtn = document.createElement('button');
    priceBtn.setAttribute('data-act', 'price');
    priceBtn.textContent = 'Price';

    var deleteBtn = document.createElement('button');
    deleteBtn.setAttribute('data-act', 'delete');
    deleteBtn.textContent = 'Del';

    quickDiv.appendChild(enrichBtn);
    quickDiv.appendChild(priceBtn);
    quickDiv.appendChild(deleteBtn);

    var metaDiv = document.createElement('div');
    metaDiv.className = 'meta';

    var titleDiv = document.createElement('div');
    titleDiv.className = 'title';
    titleDiv.textContent = it.enriched && it.enriched.title ? it.enriched.title : 'Untitled';

    var seriesDiv = document.createElement('div');
    var seriesText = '';
    if (it.enriched && it.enriched.series) seriesText += it.enriched.series;
    seriesText += ' ';
    if (it.enriched && it.enriched.issueNumber) seriesText += it.enriched.issueNumber;
    seriesDiv.textContent = seriesText;

    var publisherDiv = document.createElement('div');
    publisherDiv.textContent = it.enriched && it.enriched.publisher ? it.enriched.publisher : '';

    metaDiv.appendChild(titleDiv);
    metaDiv.appendChild(seriesDiv);
    metaDiv.appendChild(publisherDiv);

    el.appendChild(img);
    el.appendChild(quickDiv);
    el.appendChild(metaDiv);

    img.addEventListener('click', (function (id) {
      return function () { if (typeof onSelect === 'function') onSelect(id); };
    })(it._id));

    var actionHandler = function (act, id) {
      return function (ev) {
        ev.stopPropagation();
        if (typeof onAction === 'function') onAction(act, id);
      };
    };

    enrichBtn.addEventListener('click', actionHandler('enrich', it._id));
    priceBtn.addEventListener('click', actionHandler('price', it._id));
    deleteBtn.addEventListener('click', actionHandler('delete', it._id));

    gridEl.appendChild(el);
  }
}

/**
 * viewer.js — Progressive enhancement for issue pages.
 * Creates a full-screen image viewer modal with interactive OCR panel.
 */
(function () {
  'use strict';

  // ── DOM setup ────────────────────────────────────────────────────────────
  // Read page data from either .issue-page-card (new layout) or .page-thumb (legacy)
  var pageCards = Array.from(document.querySelectorAll('.issue-page-card'));
  var pageThumbs = pageCards.length ? pageCards : Array.from(document.querySelectorAll('.page-thumb'));
  if (!pageThumbs.length) return;

  var pages = pageThumbs.map(function (el) {
    return {
      // The number in the scan's file name (page_03.jpg = 3), which ?page= links use.
      // Read from the URL, not data-page, so cached issue pages stay right.
      num: parseInt((el.dataset.imageUrl.match(/page_(\d+)\.\w+$/) || [])[1] || el.dataset.page, 10),
      imageUrl: el.dataset.imageUrl,
    };
  });

  var openBtn = document.getElementById('open-viewer');
  var issueTitleEl = document.querySelector('.issue-header h1');
  var issueTitle = issueTitleEl ? issueTitleEl.textContent.trim() : '';
  // ?page=N is a page's number, not its place in the list: hidden scans leave gaps.
  var initialPage = parseInt(new URLSearchParams(window.location.search).get('page'), 10);

  // ── Viewer state ─────────────────────────────────────────────────────────
  const ZOOM_MIN = 1;
  const ZOOM_MAX = 6;
  const ZOOM_STEP = 1.25;
  const PRELOAD_AHEAD = 2;

  var state = {
    currentPageIndex: 0,
    zoomLevel: 1,
    pageCache: {},
    thumbnailsVisible: false,
  };

  var panState = {
    isDragging: false,
    startX: 0,
    startY: 0,
    translateX: 0,
    translateY: 0,
  };

  // ── OCR state ────────────────────────────────────────────────────────────
  var ocrState = { currentData: null, panelVisible: false, activeRegionIdx: -1, ocrCache: {} };

  // ── Build modal DOM ───────────────────────────────────────────────────────
  function buildModal() {
    var modal = document.createElement('div');
    modal.id = 'dp-viewer-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Issue viewer');
    modal.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:9000',
      'display:none',
      'flex-direction:column',
      'background:#111',
      'color:#fff',
    ].join(';');

    modal.innerHTML = [
      /* Header */
      '<div id="dpv-header" style="display:flex;align-items:center;gap:0.5rem;padding:0.5rem 1rem;background:#1a1a1a;border-bottom:1px solid #333;flex-shrink:0;flex-wrap:wrap;">',
        '<button id="dpv-close" title="Close (Esc)" aria-label="Close viewer" style="background:none;border:none;color:#fff;font-size:1.4rem;cursor:pointer;padding:0.25rem 0.5rem;line-height:1;">&times;</button>',
        '<div style="flex:1;min-width:0;">',
          '<span id="dpv-title" style="font-weight:700;font-size:0.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;">' + escapeHtml(issueTitle) + '</span>',
        '</div>',
        '<div id="dpv-page-nav" style="display:flex;align-items:center;gap:0.25rem;">',
          '<button id="dpv-prev-page" title="Previous page (&#x2190;)" aria-label="Previous page" style="background:none;border:none;color:#fff;font-size:1.2rem;cursor:pointer;padding:0.25rem 0.5rem;">&#x2039;</button>',
          '<span style="font-size:0.85rem;white-space:nowrap;">Page <span id="dpv-current-page">1</span> / <span id="dpv-total-pages">' + pages.length + '</span></span>',
          '<button id="dpv-next-page" title="Next page (&#x2192;)" aria-label="Next page" style="background:none;border:none;color:#fff;font-size:1.2rem;cursor:pointer;padding:0.25rem 0.5rem;">&#x203A;</button>',
        '</div>',
        '<div id="dpv-hits" class="dpv-hits hidden" aria-live="polite">',
          '<button id="dpv-prev-hit" title="Previous match (Shift+N)" aria-label="Previous match">&#x2039;</button>',
          '<span id="dpv-hit-label"></span>',
          '<button id="dpv-next-hit" title="Next match (N)" aria-label="Next match">&#x203A;</button>',
        '</div>',
        '<div style="display:flex;align-items:center;gap:0.25rem;">',
          '<button id="dpv-zoom-out" title="Zoom out (-)" aria-label="Zoom out" style="background:none;border:none;color:#fff;font-size:1rem;cursor:pointer;padding:0.25rem 0.5rem;">&#x2212;</button>',
          '<span id="dpv-zoom-label" style="font-size:0.8rem;min-width:3ch;text-align:center;">1&times;</span>',
          '<button id="dpv-zoom-in" title="Zoom in (+)" aria-label="Zoom in" style="background:none;border:none;color:#fff;font-size:1rem;cursor:pointer;padding:0.25rem 0.5rem;">+</button>',
          '<button id="dpv-zoom-reset" title="Reset zoom (0)" aria-label="Reset zoom" style="background:none;border:none;color:#aaa;font-size:0.75rem;cursor:pointer;padding:0.25rem 0.5rem;">Fit</button>',
        '</div>',
        '<div style="display:flex;align-items:center;gap:0.25rem;">',
          '<button id="dpv-ocr-toggle" class="ocr-toggle-btn" title="Read Text (R)" aria-label="Toggle OCR text panel">',
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>',
            '<span>Read Text</span>',
          '</button>',
          '<button id="dpv-thumbs-toggle" title="Thumbnails (T)" aria-label="Toggle thumbnails" style="background:none;border:none;color:#fff;font-size:0.8rem;cursor:pointer;padding:0.25rem 0.5rem;border:1px solid #555;border-radius:3px;">Pages</button>',
          '<button id="dpv-fullscreen" title="Fullscreen (F)" aria-label="Toggle fullscreen" style="background:none;border:none;color:#fff;font-size:1rem;cursor:pointer;padding:0.25rem 0.5rem;">&#x26F6;</button>',
          '<button id="dpv-download" title="Download (D)" aria-label="Download page" style="background:none;border:none;color:#fff;font-size:1rem;cursor:pointer;padding:0.25rem 0.5rem;">&#x2193;</button>',
        '</div>',
      '</div>',

      /* Body: image area + OCR panel side by side */
      '<div id="dpv-body" style="flex:1;display:flex;overflow:hidden;">',

        /* Image area */
        '<div id="dpv-image-wrapper" style="flex:1;overflow:hidden;position:relative;display:flex;align-items:center;justify-content:center;cursor:zoom-in;">',
          '<div id="dpv-image-container" style="transform-origin:center center;transition:transform 0.15s ease;display:flex;align-items:center;justify-content:center;position:relative;">',
            '<img id="dpv-image" alt="Page image" style="max-width:100%;max-height:calc(100vh - 120px);object-fit:contain;user-select:none;-webkit-user-drag:none;display:block;" />',
            '<div id="dpv-ocr-overlays" style="position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;"></div>',
          '</div>',
          '<div id="dpv-loading" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.5);">',
            '<div style="width:40px;height:40px;border:3px solid #555;border-top-color:#fff;border-radius:50%;animation:dpv-spin 0.8s linear infinite;"></div>',
          '</div>',
          /* Overlay nav arrows */
          '<button id="dpv-prev-overlay" aria-label="Previous page" style="position:absolute;left:0;top:0;bottom:0;width:60px;background:linear-gradient(to right,rgba(0,0,0,0.4),transparent);border:none;color:#fff;font-size:2rem;cursor:pointer;display:flex;align-items:center;justify-content:flex-start;padding-left:0.75rem;">&#x2039;</button>',
          '<button id="dpv-next-overlay" aria-label="Next page" style="position:absolute;right:0;top:0;bottom:0;width:60px;background:linear-gradient(to left,rgba(0,0,0,0.4),transparent);border:none;color:#fff;font-size:2rem;cursor:pointer;display:flex;align-items:center;justify-content:flex-end;padding-right:0.75rem;">&#x203A;</button>',
        '</div>',

        /* OCR Panel */
        '<div id="ocr-panel" class="hidden">',
          '<div id="ocr-panel-header">',
            '<span class="ocr-panel-title">Page Text</span>',
            '<a id="ocr-alto-link" class="ocr-alto-link hidden" download title="This page\'s text with the position of every word (ALTO XML)">ALTO XML</a>',
            '<button id="ocr-panel-close" title="Close panel">&times;</button>',
          '</div>',
          '<div id="ocr-panel-content"></div>',
        '</div>',

      '</div>',

      /* Thumbnail strip */
      '<div id="dpv-thumb-strip" style="display:none;background:#1a1a1a;border-top:1px solid #333;padding:0.5rem;overflow-x:auto;white-space:nowrap;flex-shrink:0;max-height:140px;">',
        '<div id="dpv-thumb-container" style="display:inline-flex;gap:0.5rem;"></div>',
      '</div>',

      /* Keyframe for spinner */
      '<style>@keyframes dpv-spin{to{transform:rotate(360deg)}}</style>',
    ].join('');

    document.body.appendChild(modal);
    return modal;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ── Modal refs (set after build) ─────────────────────────────────────────
  var modal, imgEl, imgContainer, imgWrapper, loadingEl;
  var prevPageBtn, nextPageBtn, prevOverlay, nextOverlay;
  var thumbStrip, thumbContainer;
  var zoomLabel;
  var ocrToggleBtn, ocrPanel, ocrPanelContent, ocrOverlays;

  // ── Open / close ─────────────────────────────────────────────────────────
  function openViewer() {
    if (!modal) {
      modal = buildModal();
      imgEl = document.getElementById('dpv-image');
      imgContainer = document.getElementById('dpv-image-container');
      imgWrapper = document.getElementById('dpv-image-wrapper');
      loadingEl = document.getElementById('dpv-loading');
      prevPageBtn = document.getElementById('dpv-prev-page');
      nextPageBtn = document.getElementById('dpv-next-page');
      prevOverlay = document.getElementById('dpv-prev-overlay');
      nextOverlay = document.getElementById('dpv-next-overlay');
      thumbStrip = document.getElementById('dpv-thumb-strip');
      thumbContainer = document.getElementById('dpv-thumb-container');
      zoomLabel = document.getElementById('dpv-zoom-label');
      ocrToggleBtn = document.getElementById('dpv-ocr-toggle');
      ocrPanel = document.getElementById('ocr-panel');
      ocrPanelContent = document.getElementById('ocr-panel-content');
      ocrOverlays = document.getElementById('dpv-ocr-overlays');

      bindEvents();
      buildThumbnails();
    }

    // A hidden or unknown page opens the front of the issue
    state.currentPageIndex = Math.max(0, pages.findIndex(function (p) { return p.num === initialPage; }));
    state.zoomLevel = 1;
    panState.translateX = 0;
    panState.translateY = 0;
    state.thumbnailsVisible = false;
    thumbStrip.style.display = 'none';

    ocrState.panelVisible = false;
    ocrState.activeRegionIdx = -1;
    ocrState.currentData = null;
    ocrPanel.classList.add('hidden');
    ocrToggleBtn.classList.remove('active');

    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    history.pushState({ dpViewerOpen: true }, '', window.location.href);

    loadPage(state.currentPageIndex);

    // Preload next pages
    for (var i = 1; i <= PRELOAD_AHEAD && i < pages.length; i++) {
      preloadPage(state.currentPageIndex + i);
    }
  }

  function closeViewer() {
    if (!modal || modal.style.display === 'none') return;
    modal.style.display = 'none';
    document.body.style.overflow = '';
    state.thumbnailsVisible = false;
    hideOCRPanel();
    if (history.state && history.state.dpViewerOpen) {
      history.back();
    }
  }

  // ── Page loading ─────────────────────────────────────────────────────────
  function loadPage(index) {
    if (index < 0 || index >= pages.length) return;
    state.currentPageIndex = index;
    resetZoom();
    showLoading(true);

    var page = pages[index];
    var url = page.imageUrl;

    // Clear OCR overlays for new page
    ocrState.currentData = null;
    ocrState.activeRegionIdx = -1;
    ocrOverlays.innerHTML = '';
    ocrPanelContent.innerHTML = '';

    if (state.pageCache[url]) {
      imgEl.src = url;
      imgEl.style.opacity = '1';
      showLoading(false);
      updateUI();
      loadOCRForPage(url);
      return;
    }

    imgEl.style.opacity = '0';
    var tmp = new Image();
    tmp.onload = function () {
      state.pageCache[url] = true;
      imgEl.src = url;
      imgEl.style.opacity = '1';
      showLoading(false);
      updateUI();
      loadOCRForPage(url);
    };
    tmp.onerror = function () {
      showLoading(false);
      updateUI();
    };
    tmp.src = url;
  }

  function preloadPage(index) {
    if (index < 0 || index >= pages.length) return;
    var url = pages[index].imageUrl;
    if (state.pageCache[url]) return;
    var img = new Image();
    img.onload = function () { state.pageCache[url] = true; };
    img.src = url;
  }

  function navigatePage(dir) {
    var next = state.currentPageIndex + dir;
    if (next >= 0 && next < pages.length) {
      loadPage(next);
      preloadPage(next + dir);
    }
  }

  // ── Zoom & pan ───────────────────────────────────────────────────────────
  function resetZoom() {
    state.zoomLevel = 1;
    panState.translateX = 0;
    panState.translateY = 0;
    applyTransform();
    imgWrapper.style.cursor = 'zoom-in';
  }

  function zoomImage(dir) {
    if (dir > 0) {
      state.zoomLevel = Math.min(state.zoomLevel * ZOOM_STEP, ZOOM_MAX);
    } else {
      state.zoomLevel = Math.max(state.zoomLevel / ZOOM_STEP, ZOOM_MIN);
    }
    if (state.zoomLevel <= 1) {
      state.zoomLevel = 1;
      panState.translateX = 0;
      panState.translateY = 0;
    }
    applyTransform();
    imgWrapper.style.cursor = state.zoomLevel > 1 ? 'grab' : 'zoom-in';
  }

  function zoomToPoint(e) {
    var targetZoom = Math.max(2, state.zoomLevel);
    var rect = imgContainer.getBoundingClientRect();
    var clickXRatio = (e.clientX - rect.left) / rect.width;
    var clickYRatio = (e.clientY - rect.top) / rect.height;

    var tx = (0.5 - clickXRatio) * rect.width;
    var ty = (0.5 - clickYRatio) * rect.height;
    var maxTx = rect.width * (1 - 1 / targetZoom) / 2;
    var maxTy = rect.height * (1 - 1 / targetZoom) / 2;

    state.zoomLevel = targetZoom;
    panState.translateX = Math.max(-maxTx, Math.min(maxTx, tx));
    panState.translateY = Math.max(-maxTy, Math.min(maxTy, ty));
    applyTransform();
    imgWrapper.style.cursor = 'grab';
  }

  function zoomToRegion(bbox, imgW, imgH) {
    var targetZoom = Math.max(2, state.zoomLevel);
    // Use the natural (unscaled) image dimensions for calculation
    var natW = imgEl.naturalWidth || imgEl.width;
    var natH = imgEl.naturalHeight || imgEl.height;
    var wrapRect = imgWrapper.getBoundingClientRect();
    // Displayed image size at 1x (fit to wrapper)
    var baseW = wrapRect.width;
    var baseH = (natH / natW) * baseW;
    if (baseH > wrapRect.height) {
      baseH = wrapRect.height;
      baseW = (natW / natH) * baseH;
    }

    // Center of region as fraction of image
    var cx = ((bbox[0] + bbox[2]) / 2) / imgW;
    // Place top of region ~30% from viewport top so text starts visible
    var regionTopFrac = bbox[1] / imgH;
    var regionBotFrac = bbox[3] / imgH;
    var cy = regionTopFrac + (regionBotFrac - regionTopFrac) * 0.3;

    // Translate to center that point in the wrapper
    var tx = (0.5 - cx) * baseW;
    var ty = (0.5 - cy) * baseH;
    // Clamp so image edges don't pull past wrapper center
    var maxTx = baseW * (targetZoom - 1) / (2 * targetZoom);
    var maxTy = baseH * (targetZoom - 1) / (2 * targetZoom);

    state.zoomLevel = targetZoom;
    panState.translateX = Math.max(-maxTx, Math.min(maxTx, tx));
    panState.translateY = Math.max(-maxTy, Math.min(maxTy, ty));
    applyTransform();
    imgWrapper.style.cursor = 'grab';
  }

  function applyTransform() {
    imgContainer.style.transform = 'scale(' + state.zoomLevel + ') translate(' + panState.translateX + 'px, ' + panState.translateY + 'px)';
    var pct = Math.round(state.zoomLevel * 100);
    zoomLabel.textContent = state.zoomLevel === 1 ? '1\u00D7' : pct + '%';
  }

  // ── UI helpers ───────────────────────────────────────────────────────────
  function showLoading(show) {
    loadingEl.style.display = show ? 'flex' : 'none';
  }

  function updateUI() {
    var idx = state.currentPageIndex;
    document.getElementById('dpv-current-page').textContent = idx + 1;
    document.getElementById('dpv-total-pages').textContent = pages.length;

    var atStart = idx <= 0;
    var atEnd = idx >= pages.length - 1;

    prevPageBtn.style.opacity = atStart ? '0.3' : '1';
    prevPageBtn.style.pointerEvents = atStart ? 'none' : '';
    nextPageBtn.style.opacity = atEnd ? '0.3' : '1';
    nextPageBtn.style.pointerEvents = atEnd ? 'none' : '';

    prevOverlay.style.display = atStart ? 'none' : 'flex';
    nextOverlay.style.display = atEnd ? 'none' : 'flex';

    // Hide page nav if only one page
    var pageNavEl = document.getElementById('dpv-page-nav');
    if (pageNavEl) pageNavEl.style.display = pages.length <= 1 ? 'none' : 'flex';

    var thumbsBtn = document.getElementById('dpv-thumbs-toggle');
    if (thumbsBtn) thumbsBtn.style.display = pages.length <= 1 ? 'none' : '';

    updateThumbnailSelection();
  }

  // ── Thumbnails ───────────────────────────────────────────────────────────
  function buildThumbnails() {
    thumbContainer.innerHTML = '';
    pages.forEach(function (page, i) {
      var div = document.createElement('div');
      div.style.cssText = 'display:inline-block;width:70px;height:90px;position:relative;cursor:pointer;border-radius:3px;overflow:hidden;border:2px solid transparent;flex-shrink:0;vertical-align:top;';
      div.dataset.thumbIndex = i;

      var img = document.createElement('img');
      img.src = page.imageUrl;
      img.alt = 'Page ' + (i + 1);
      img.loading = 'lazy';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;';

      var label = document.createElement('div');
      label.textContent = i + 1;
      label.style.cssText = 'position:absolute;bottom:0;left:0;right:0;background:rgba(0,0,0,0.7);color:#fff;font-size:0.7rem;text-align:center;padding:2px 0;';

      div.appendChild(img);
      div.appendChild(label);
      div.addEventListener('click', function () { loadPage(i); });
      thumbContainer.appendChild(div);
    });
  }

  function updateThumbnailSelection() {
    var thumbs = thumbContainer.querySelectorAll('[data-thumb-index]');
    thumbs.forEach(function (t, i) {
      t.style.borderColor = i === state.currentPageIndex ? 'var(--unc-hyperlink-blue, #4b9cd3)' : 'transparent';
    });
    var active = thumbs[state.currentPageIndex];
    if (active && state.thumbnailsVisible) {
      active.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }

  function toggleThumbnails() {
    state.thumbnailsVisible = !state.thumbnailsVisible;
    thumbStrip.style.display = state.thumbnailsVisible ? 'block' : 'none';
    if (state.thumbnailsVisible) updateThumbnailSelection();
  }

  // ── Download ─────────────────────────────────────────────────────────────
  function downloadPage() {
    var page = pages[state.currentPageIndex];
    if (!page) return;
    var url = page.imageUrl;
    var ext = (url.split('/').pop() || '').split('.').pop() || 'jpg';
    var parts = window.location.pathname.split('/').filter(Boolean); // ["papers", slug, "YYYY-MM-DD"]
    var paperSlug = parts[1] || 'paper';
    var issueDate = parts[2] || '';
    var pageStr = ('0' + page.num).slice(-2);
    var filename = paperSlug + '_' + issueDate + '_' + pageStr + '.' + ext;
    // Use same-origin download proxy so Content-Disposition triggers a save
    var r2Path = url.replace('https://pages.dangerouspress.org/', '');
    var downloadUrl = '/download/' + r2Path + '?fn=' + encodeURIComponent(filename);
    var a = document.createElement('a');
    a.href = downloadUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  // ── Fullscreen ───────────────────────────────────────────────────────────
  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      modal.requestFullscreen && modal.requestFullscreen().catch(function () {});
    } else {
      document.exitFullscreen && document.exitFullscreen();
    }
  }

  // ── OCR functions ────────────────────────────────────────────────────────
  function loadOCRForPage(imageUrl) {
    // Derive JSON URL from image URL: replace extension with .json
    // Proxy through /ocr/ route to avoid CORS issues
    var r2Path = imageUrl.replace('https://pages.dangerouspress.org/', '');
    var jsonUrl = '/ocr/' + r2Path.replace(/\.[^.]+$/, '.json');

    // Check cache
    if (ocrState.ocrCache[jsonUrl]) {
      ocrState.currentData = ocrState.ocrCache[jsonUrl];
      renderOCRPanel(ocrState.currentData);
      renderOCROverlays(ocrState.currentData);
      ocrToggleBtn.classList.remove('hidden');
      if (!ocrState.panelVisible) showOCRPanel();
      loadWordHits(r2Path);
      return;
    }

    fetch(jsonUrl)
      .then(function (resp) {
        if (!resp.ok) throw new Error('No OCR data');
        return resp.json();
      })
      .then(function (data) {
        if (!data || !data.regions || !data.regions.length) {
          ocrState.currentData = null;
          ocrToggleBtn.classList.add('hidden');
          if (ocrState.panelVisible) hideOCRPanel();
          return;
        }
        ocrState.ocrCache[jsonUrl] = data;
        ocrState.currentData = data;
        renderOCRPanel(data);
        renderOCROverlays(data);
        ocrToggleBtn.classList.remove('hidden');
        if (!ocrState.panelVisible) showOCRPanel();
        autoHighlightSearchQuery(data);
        loadWordHits(r2Path);
      })
      .catch(function () {
        ocrState.currentData = null;
        ocrToggleBtn.classList.add('hidden');
        if (ocrState.panelVisible) hideOCRPanel();
      });
  }

  function renderOCRPanel(data) {
    if (!data || !data.regions) { ocrPanelContent.innerHTML = ''; return; }
    var html = '';
    data.regions.forEach(function (region, idx) {
      var tag, cls;
      switch (region.type) {
        case 'doc_title':
          tag = 'h2'; cls = 'ocr-block-title'; break;
        case 'paragraph_title':
          tag = 'h3'; cls = 'ocr-block-subtitle'; break;
        default:
          tag = 'p'; cls = 'ocr-block-text'; break;
      }
      html += '<' + tag + ' class="' + cls + '" data-ocr-idx="' + idx + '">' + escapeHtml(region.text) + '</' + tag + '>';
    });
    ocrPanelContent.innerHTML = html;

    // Bind click handlers
    var blocks = ocrPanelContent.querySelectorAll('[data-ocr-idx]');
    blocks.forEach(function (block) {
      block.addEventListener('click', function () {
        var idx = parseInt(block.dataset.ocrIdx, 10);
        highlightOCRRegion(idx, 'text');
      });
    });
  }

  function renderOCROverlays(data) {
    ocrOverlays.innerHTML = '';
    if (!data || !data.regions || !data.width || !data.height) return;
    var imgW = data.width;
    var imgH = data.height;

    data.regions.forEach(function (region, idx) {
      if (!region.bbox || region.bbox.length < 4) return;
      var x1 = region.bbox[0], y1 = region.bbox[1], x2 = region.bbox[2], y2 = region.bbox[3];
      var box = document.createElement('div');
      box.className = 'ocr-overlay-box';
      box.dataset.ocrIdx = idx;
      box.style.left = (x1 / imgW * 100) + '%';
      box.style.top = (y1 / imgH * 100) + '%';
      box.style.width = ((x2 - x1) / imgW * 100) + '%';
      box.style.height = ((y2 - y1) / imgH * 100) + '%';
      ocrOverlays.appendChild(box);
    });
  }

  function hitTestOCRRegion(e) {
    if (!ocrState.currentData || !ocrState.currentData.regions) return -1;
    var data = ocrState.currentData;
    var imgW = data.width;
    var imgH = data.height;
    if (!imgW || !imgH) return -1;

    var rect = imgEl.getBoundingClientRect();
    var clickX = (e.clientX - rect.left) / rect.width * imgW;
    var clickY = (e.clientY - rect.top) / rect.height * imgH;

    var bestIdx = -1;
    var bestArea = Infinity;

    data.regions.forEach(function (region, idx) {
      if (!region.bbox || region.bbox.length < 4) return;
      var x1 = region.bbox[0], y1 = region.bbox[1], x2 = region.bbox[2], y2 = region.bbox[3];
      if (clickX >= x1 && clickX <= x2 && clickY >= y1 && clickY <= y2) {
        var area = (x2 - x1) * (y2 - y1);
        if (area < bestArea) {
          bestArea = area;
          bestIdx = idx;
        }
      }
    });

    return bestIdx;
  }

  function highlightOCRRegion(idx, source) {
    // Toggle off if clicking same region
    if (idx === ocrState.activeRegionIdx) {
      clearOCRHighlight();
      return;
    }

    clearOCRHighlight();
    ocrState.activeRegionIdx = idx;

    // Highlight text block in panel — top of selection always visible
    var textBlock = ocrPanelContent.querySelector('[data-ocr-idx="' + idx + '"]');
    if (textBlock) {
      textBlock.classList.add('ocr-block-highlight');
      textBlock.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // Highlight overlay box
    var overlayBox = ocrOverlays.querySelector('[data-ocr-idx="' + idx + '"]');
    if (overlayBox) {
      overlayBox.classList.add('ocr-overlay-active');
    }

    // Always zoom/pan image to center on the selected region
    var data = ocrState.currentData;
    if (data && data.regions[idx] && data.regions[idx].bbox) {
      zoomToRegion(data.regions[idx].bbox, data.width, data.height);
    }

    // Show panel if not visible
    if (!ocrState.panelVisible) showOCRPanel();

    // (keep existing source === 'image' block empty since we now always zoom)
    if (source === 'image') {
    }
  }

  function clearOCRHighlight() {
    ocrState.activeRegionIdx = -1;
    var highlighted = ocrPanelContent.querySelectorAll('.ocr-block-highlight');
    highlighted.forEach(function (el) { el.classList.remove('ocr-block-highlight'); });
    var activeOverlays = ocrOverlays.querySelectorAll('.ocr-overlay-active');
    activeOverlays.forEach(function (el) { el.classList.remove('ocr-overlay-active'); });
  }

  function toggleOCRPanel() {
    if (ocrState.panelVisible) {
      hideOCRPanel();
    } else {
      showOCRPanel();
    }
  }

  function showOCRPanel() {
    ocrState.panelVisible = true;
    ocrPanel.classList.remove('hidden');
    ocrToggleBtn.classList.add('active');
    ocrOverlays.classList.add('ocr-overlays-visible');
  }

  function hideOCRPanel() {
    ocrState.panelVisible = false;
    ocrPanel.classList.add('hidden');
    ocrToggleBtn.classList.remove('active');
    ocrOverlays.classList.remove('ocr-overlays-visible');
    clearOCRHighlight();
  }

  function navigateOCRRegion(dir) {
    if (!ocrState.currentData || !ocrState.currentData.regions.length) return;
    var count = ocrState.currentData.regions.length;
    var next;
    if (ocrState.activeRegionIdx < 0) {
      next = dir > 0 ? 0 : count - 1;
    } else {
      next = ocrState.activeRegionIdx + dir;
      if (next < 0) next = count - 1;
      if (next >= count) next = 0;
    }
    highlightOCRRegion(next, 'text');
  }

  // ── Search query / region auto-highlight ────────────────────────────────
  var urlParams = new URLSearchParams(window.location.search);
  var searchQuery = urlParams.get('q');
  // ?region=N (index into the page's OCR regions) jumps straight to one article,
  // e.g. from topic guides. It wins over ?q= and applies once, on the first page loaded.
  var targetRegion = urlParams.has('region') ? parseInt(urlParams.get('region'), 10) : NaN;

  function autoHighlightSearchQuery(data) {
    if (!data || !data.regions) return;
    if (!isNaN(targetRegion)) {
      var r = targetRegion;
      targetRegion = NaN;
      searchQuery = null;
      if (r >= 0 && r < data.regions.length) {
        setTimeout(function () { highlightOCRRegion(r, 'text'); }, 300);
        return;
      }
    }
    if (!searchQuery) return;
    // Strip quotes/punctuation, split into terms
    var terms = searchQuery.toLowerCase().replace(/["'\u201c\u201d\u2018\u2019]/g, '').split(/\s+/).filter(Boolean);
    if (!terms.length) return;

    // Score each region by how many search terms it contains — pick the best match
    var bestIdx = -1;
    var bestScore = 0;
    for (var i = 0; i < data.regions.length; i++) {
      var regionText = (data.regions[i].text || '').toLowerCase();
      var score = 0;
      for (var t = 0; t < terms.length; t++) {
        var term = terms[t];
        if (term.endsWith('*')) {
          // Prefix/wildcard match: "corner*" matches "corner", "corners", "cornered", etc.
          var prefix = term.slice(0, -1);
          if (prefix && regionText.indexOf(prefix) >= 0) score++;
        } else {
          if (regionText.indexOf(term) >= 0) score++;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      var idx = bestIdx;
      setTimeout(function () { highlightOCRRegion(idx, 'text'); }, 300);
      searchQuery = null;
    }
  }

  // ── Word-level search hits ───────────────────────────────────────────────
  // page_NN.words.json (next to the page's OCR JSON) gives each word's box:
  // {width, height, regions: [{i, lines: [[[x0, y0, x1, y1, text, wc, whole?], ...]]}]}.
  // wc is how the box was found (100 a detected word that reads the same, 80 aligned
  // between those, 50 on its printed line, 20 in its region): 80+ gets a box on the
  // word, lower gets its line. Terms match as FTS5 does: Porter stems, 'term*' prefixes.
  // The query stays for the visit, so later pages of the issue are highlighted too.
  var hitQuery = new URLSearchParams(window.location.search).get('q');
  var hitTerms = parseHitTerms(hitQuery);
  var wordState = { cache: {}, hits: [], idx: -1, width: 0, height: 0 };

  function parseHitTerms(q) {
    if (!q) return [];
    var stem = window.dpStem || function (w) { return w; };
    return q.toLowerCase().replace(/["'\u201c\u201d\u2018\u2019]/g, ' ')
      .split(/\s+/).filter(function (t) { return t && !/^(and|or|not|near)$/.test(t); })
      .map(function (t) {
        var prefix = /\*$/.test(t);
        var w = t.replace(/[^a-z0-9]/g, '');
        return w ? { prefix: prefix, w: prefix ? w : stem(w) } : null;
      }).filter(Boolean);
  }

  function wordMatches(text) {
    var w = (text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!w) return false;
    var s = (window.dpStem || function (x) { return x; })(w);
    for (var i = 0; i < hitTerms.length; i++) {
      var t = hitTerms[i];
      if (t.prefix ? w.indexOf(t.w) === 0 : s === t.w) return true;
    }
    return false;
  }

  function updateAltoLink(r2Path) {
    var a = document.getElementById('ocr-alto-link');
    if (!a) return;
    var url = '/ocr/' + r2Path.replace(/\.[^.]+$/, '.alto.xml');
    a.classList.add('hidden');
    fetch(url, { method: 'HEAD' }).then(function (r) {
      if (!r.ok) return;
      a.href = url;
      a.setAttribute('download', r2Path.replace(/\//g, '_').replace(/\.[^.]+$/, '.alto.xml'));
      a.classList.remove('hidden');
    }).catch(function () {});
  }

  function loadWordHits(r2Path) {
    updateAltoLink(r2Path);
    clearWordHits();
    if (!hitTerms.length) return;
    var url = '/ocr/' + r2Path.replace(/\.[^.]+$/, '.words.json');
    var page = state.currentPageIndex;
    var got = wordState.cache[url] ? Promise.resolve(wordState.cache[url]) :
      fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    got.then(function (data) {
      if (!data || state.currentPageIndex !== page) return;   // no word file (yet), or the reader moved on
      wordState.cache[url] = data;
      showWordHits(data);
    });
  }

  function clearWordHits() {
    wordState.hits = []; wordState.idx = -1;
    var old = ocrOverlays ? ocrOverlays.querySelectorAll('.word-hit') : [];
    for (var i = 0; i < old.length; i++) old[i].remove();
    var nav = document.getElementById('dpv-hits');
    if (nav) nav.classList.add('hidden');
  }

  function showWordHits(data) {
    var W = data.width, H = data.height, hits = [];
    (data.regions || []).forEach(function (r) {
      (r.lines || []).forEach(function (line) {
        var lb = [Infinity, Infinity, -Infinity, -Infinity];
        line.forEach(function (w) {
          lb[0] = Math.min(lb[0], w[0]); lb[1] = Math.min(lb[1], w[1]);
          lb[2] = Math.max(lb[2], w[2]); lb[3] = Math.max(lb[3], w[3]);
        });
        line.forEach(function (w) {
          if (!wordMatches(w[6] || w[4])) return;
          var precise = w[5] >= 80;
          hits.push({ box: precise ? [w[0], w[1], w[2], w[3]] : lb, precise: precise, region: r.i });
        });
      });
    });
    wordState.hits = hits; wordState.width = W; wordState.height = H;
    hits.forEach(function (h, k) {
      var b = h.box, pad = h.precise ? 2 : 0;
      var el = document.createElement('div');
      el.className = 'word-hit' + (h.precise ? '' : ' word-hit-line');
      el.dataset.hit = k;
      el.style.left = ((b[0] - pad) / W * 100) + '%';
      el.style.top = ((b[1] - pad) / H * 100) + '%';
      el.style.width = ((b[2] - b[0] + 2 * pad) / W * 100) + '%';
      el.style.height = ((b[3] - b[1] + 2 * pad) / H * 100) + '%';
      ocrOverlays.appendChild(el);
    });
    var nav = document.getElementById('dpv-hits');
    if (!hits.length) { nav.classList.add('hidden'); return; }
    nav.classList.remove('hidden');
    // after the region highlight (300 ms), so the first match is what's in view
    setTimeout(function () { gotoHit(0); }, 350);
  }

  function gotoHit(k) {
    var n = wordState.hits.length;
    if (!n) return;
    wordState.idx = (k + n) % n;
    var h = wordState.hits[wordState.idx];
    var els = ocrOverlays.querySelectorAll('.word-hit');
    for (var i = 0; i < els.length; i++) els[i].classList.toggle('word-hit-active', +els[i].dataset.hit === wordState.idx);
    document.getElementById('dpv-hit-label').textContent = (wordState.idx + 1) + ' of ' + n + (n === 1 ? ' match' : ' matches');
    var b = h.box, H = wordState.height, W = wordState.width, ctx = 6 * (b[3] - b[1]);
    zoomToRegion([b[0], Math.max(0, b[1] - ctx), b[2], Math.min(H, b[3] + ctx)], W, H);
  }

  // ── Event binding ────────────────────────────────────────────────────────
  function bindEvents() {
    // Header buttons
    document.getElementById('dpv-close').addEventListener('click', closeViewer);
    document.getElementById('dpv-prev-page').addEventListener('click', function () { navigatePage(-1); });
    document.getElementById('dpv-next-page').addEventListener('click', function () { navigatePage(1); });
    document.getElementById('dpv-prev-overlay').addEventListener('click', function () { navigatePage(-1); });
    document.getElementById('dpv-next-overlay').addEventListener('click', function () { navigatePage(1); });
    document.getElementById('dpv-zoom-in').addEventListener('click', function () { zoomImage(1); });
    document.getElementById('dpv-zoom-out').addEventListener('click', function () { zoomImage(-1); });
    document.getElementById('dpv-zoom-reset').addEventListener('click', resetZoom);
    document.getElementById('dpv-thumbs-toggle').addEventListener('click', toggleThumbnails);
    document.getElementById('dpv-fullscreen').addEventListener('click', toggleFullscreen);
    document.getElementById('dpv-download').addEventListener('click', downloadPage);
    document.getElementById('dpv-prev-hit').addEventListener('click', function () { gotoHit(wordState.idx - 1); });
    document.getElementById('dpv-next-hit').addEventListener('click', function () { gotoHit(wordState.idx + 1); });

    // OCR buttons
    ocrToggleBtn.addEventListener('click', toggleOCRPanel);
    document.getElementById('ocr-panel-close').addEventListener('click', hideOCRPanel);

    // Click-to-zoom on image (with OCR hit-test)
    var clickStartX, clickStartY;
    imgEl.addEventListener('mousedown', function (e) {
      clickStartX = e.clientX;
      clickStartY = e.clientY;
    });
    imgEl.addEventListener('click', function (e) {
      var dx = Math.abs(e.clientX - clickStartX);
      var dy = Math.abs(e.clientY - clickStartY);
      if (dx >= 5 || dy >= 5) return; // was a drag

      // Try OCR hit test first
      if (ocrState.currentData) {
        var hitIdx = hitTestOCRRegion(e);
        if (hitIdx >= 0) {
          highlightOCRRegion(hitIdx, 'image');
          return;
        }
      }

      // Normal zoom behavior
      if (state.zoomLevel === 1) {
        zoomToPoint(e);
      } else {
        resetZoom();
      }
    });
    imgEl.addEventListener('dblclick', toggleFullscreen);

    // Pan (mouse)
    imgContainer.addEventListener('mousedown', function (e) {
      if (state.zoomLevel <= 1) return;
      panState.isDragging = true;
      panState.startX = e.clientX - panState.translateX;
      panState.startY = e.clientY - panState.translateY;
      imgWrapper.style.cursor = 'grabbing';
      e.preventDefault();
    });
    document.addEventListener('mousemove', function (e) {
      if (!panState.isDragging || state.zoomLevel <= 1) return;
      panState.translateX = e.clientX - panState.startX;
      panState.translateY = e.clientY - panState.startY;
      applyTransform();
      e.preventDefault();
    });
    document.addEventListener('mouseup', function () {
      if (panState.isDragging) {
        panState.isDragging = false;
        if (state.zoomLevel > 1) imgWrapper.style.cursor = 'grab';
      }
    });

    // Touch pan
    imgContainer.addEventListener('touchstart', function (e) {
      if (state.zoomLevel <= 1 || e.touches.length !== 1) return;
      panState.isDragging = true;
      panState.startX = e.touches[0].clientX - panState.translateX;
      panState.startY = e.touches[0].clientY - panState.translateY;
      e.preventDefault();
    }, { passive: false });
    imgContainer.addEventListener('touchmove', function (e) {
      if (!panState.isDragging || state.zoomLevel <= 1 || e.touches.length !== 1) return;
      panState.translateX = e.touches[0].clientX - panState.startX;
      panState.translateY = e.touches[0].clientY - panState.startY;
      applyTransform();
      e.preventDefault();
    }, { passive: false });
    imgContainer.addEventListener('touchend', function () {
      panState.isDragging = false;
    });

    // Touch swipe for page navigation
    var swipeStartX = 0;
    imgEl.addEventListener('touchstart', function (e) {
      swipeStartX = e.changedTouches[0].screenX;
    });
    imgEl.addEventListener('touchend', function (e) {
      var diff = swipeStartX - e.changedTouches[0].screenX;
      if (Math.abs(diff) > 50) {
        navigatePage(diff > 0 ? 1 : -1);
      }
    });

    // Keyboard
    document.addEventListener('keydown', function (e) {
      if (!modal || modal.style.display === 'none') return;

      // Arrow up/down for OCR navigation when panel is open
      if (ocrState.panelVisible && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        navigateOCRRegion(e.key === 'ArrowDown' ? 1 : -1);
        e.preventDefault();
        return;
      }

      switch (e.key) {
        case 'Escape':     closeViewer();       e.preventDefault(); break;
        case 'ArrowLeft':
          if (ocrState.panelVisible && ocrState.currentData && ocrState.currentData.regions.length > 0) {
            navigateOCRRegion(-1);
          } else {
            navigatePage(-1);
          }
          e.preventDefault(); break;
        case 'ArrowRight':
          if (ocrState.panelVisible && ocrState.currentData && ocrState.currentData.regions.length > 0) {
            navigateOCRRegion(1);
          } else {
            navigatePage(1);
          }
          e.preventDefault(); break;
        case '+':
        case '=':          zoomImage(1);        e.preventDefault(); break;
        case '-':
        case '_':          zoomImage(-1);       e.preventDefault(); break;
        case '0':          resetZoom();         e.preventDefault(); break;
        case 'f':
        case 'F':          toggleFullscreen();  e.preventDefault(); break;
        case 'd':
        case 'D':          downloadPage();      e.preventDefault(); break;
        case 't':
        case 'T':          if (pages.length > 1) toggleThumbnails(); e.preventDefault(); break;
        case 'r':
        case 'R':          if (ocrState.currentData) toggleOCRPanel(); e.preventDefault(); break;
        case 'n':
        case 'N':          if (wordState.hits.length) { gotoHit(wordState.idx + (e.shiftKey ? -1 : 1)); e.preventDefault(); } break;
      }
    });

    // Browser back button
    window.addEventListener('popstate', function (e) {
      if (modal && modal.style.display !== 'none') {
        modal.style.display = 'none';
        document.body.style.overflow = '';
        state.thumbnailsVisible = false;
        hideOCRPanel();
      }
    });
  }

  // ── Wire up the open button (if it exists) ──────────────────────────────
  if (openBtn) openBtn.addEventListener('click', openViewer);

  // Wire up page card clicks — open viewer on that page
  pageCards.forEach(function (card, i) {
    card.addEventListener('click', function (e) {
      e.preventDefault();
      initialPage = pages[i].num;
      openViewer();
    });
  });

  // Auto-open when a link targets something inside the issue: a search hit (?q=),
  // a specific page (?page=), or a specific article region (?region=)
  if (searchQuery || urlParams.has('page') || urlParams.has('region')) {
    openViewer();
  }

})();

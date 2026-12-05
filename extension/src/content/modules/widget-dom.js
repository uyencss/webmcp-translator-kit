// WebMCP Translator Kit — Content Script Module: Floating Mascot Widget DOM
// Architecture Contract: Compiled into extension/src/content.js via scripts/sync-content.mjs
// Content scripts run in an isolated world; modules share file-level closure scope.

  function initFloatingWidget() {
    // Only inject on HTTP(S) pages
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    if (document.getElementById('__wmt-widget-host')) return;

    const host = document.createElement('div');
    host.id = '__wmt-widget-host';
    host.setAttribute('data-wmt-ignore', 'true');
    host.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;line-height:normal;width:auto;height:auto;margin:0;padding:0;border:0;background:transparent;pointer-events:auto;';

    // Attach closed Shadow DOM
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = WIDGET_SHADOW_CSS;

    const container = document.createElement('div');
    container.innerHTML = `
      <div class="wmt-fab-anchor" id="wmt-fab-anchor">
        <button class="wmt-btn" id="wmt-fab" type="button" aria-label="WebMCP Translator" aria-expanded="false" aria-controls="wmt-panel" title="WebMCP Translator" tabindex="0">
          <div class="wmt-halo" id="wmt-halo" aria-hidden="true">
            <div class="wmt-halo-ring"></div>
            <div class="wmt-halo-orbit">
              <div class="wmt-halo-dot"></div>
            </div>
          </div>
          <div class="wmt-mascot-zzz" id="wmt-mascot-zzz" aria-hidden="true">
            <span>z</span><span>z</span><span>Z</span>
          </div>
          <img class="wmt-mascot-img" id="wmt-mascot-img" alt="Mascot" style="display: none;" />
          <svg class="wmt-default-svg" id="wmt-default-svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="m5 8 6 6"/>
            <path d="m4 14 6-6 2-3"/>
            <path d="M2 5h12"/>
            <path d="M7 2h1"/>
            <path d="m22 22-5-10-5 10"/>
            <path d="M14 18h6"/>
          </svg>
          <span class="wmt-badge" id="wmt-badge"></span>
        </button>
        <button class="wmt-fab-hide" id="wmt-fab-hide" type="button" aria-label="Hide floating icon" title="Hide floating icon">
          <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
            <path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"/>
          </svg>
        </button>
      </div>
      <div class="wmt-panel" id="wmt-panel" role="dialog" aria-label="WebMCP Translator" style="display: none;">
        <div class="wmt-header">
          <span class="wmt-title">WebMCP Translator</span>
          <button class="wmt-close" id="wmt-close" type="button" aria-label="Close">✕</button>
        </div>
        <div class="wmt-row wmt-status-row">
          <div class="wmt-status-left">
            <span class="wmt-status-lbl"></span>
            <span class="wmt-status-tag" id="wmt-status-tag"></span>
          </div>
          <button class="wmt-switch-btn" id="wmt-toggle-tab" type="button"></button>
        </div>
        <div class="wmt-row wmt-model-row">
          <span class="wmt-model-lbl"></span>
          <select class="wmt-model-select" id="wmt-model-select" aria-label="Model"></select>
        </div>
        <div class="wmt-mode-group">
          <label class="wmt-mode-label">
            <input type="radio" name="wmt-mode" value="scroll-follow" checked />
            <span class="wmt-mode-text-scroll"></span>
          </label>
          <label class="wmt-mode-label">
            <input type="radio" name="wmt-mode" value="full" />
            <span class="wmt-mode-text-full"></span>
          </label>
        </div>
        <div class="wmt-actions">
          <button class="wmt-action-btn wmt-btn-primary" id="wmt-action-translate" type="button"></button>
          <button class="wmt-action-btn wmt-btn-secondary" id="wmt-action-restore" type="button"></button>
        </div>
        <div id="wmt-progress" class="wmt-progress" role="status" aria-live="polite" style="display:none;"></div>
        <div id="wmt-warn-msg" class="wmt-warning" role="status" aria-live="polite" style="display:none;"></div>
        <div class="wmt-hint"></div>
      </div>
    `;

    shadow.appendChild(style);
    shadow.appendChild(container);

    // Query DOM refs and initialize state BEFORE mascot/busy helpers (prevents TDZ ReferenceError)
    const fab = container.querySelector('#wmt-fab');
    const fabHideBtn = container.querySelector('#wmt-fab-hide');
    const mascotImg = container.querySelector('#wmt-mascot-img');
    const defaultSvg = container.querySelector('#wmt-default-svg');
    const panel = container.querySelector('#wmt-panel');
    const badge = container.querySelector('#wmt-badge');
    const statusTag = container.querySelector('#wmt-status-tag');
    const toggleTabBtn = container.querySelector('#wmt-toggle-tab');
    const closeBtn = container.querySelector('#wmt-close');
    const translateBtn = container.querySelector('#wmt-action-translate');
    const restoreBtn = container.querySelector('#wmt-action-restore');
    const modeRadios = container.querySelectorAll('input[name="wmt-mode"]');
    const warnMsg = container.querySelector('#wmt-warn-msg');
    const progressEl = container.querySelector('#wmt-progress');
    const statusLbl = container.querySelector('.wmt-status-lbl');
    const modelSelect = container.querySelector('#wmt-model-select');
    const modelLbl = container.querySelector('.wmt-model-lbl');
    const modeTextScroll = container.querySelector('.wmt-mode-text-scroll');
    const modeTextFull = container.querySelector('.wmt-mode-text-full');
    const hintEl = container.querySelector('.wmt-hint');

    let currentUiLocale = 'vi';
    let currentTheme = 'dark';
    let currentFontScale = 'md';
    let isPanelOpen = false;
    let isDragging = false;
    let lastModelOptionsKey = '';
    let widgetState = {
      effective: 'off',
      siteEnabled: false,
      tabOverride: null,
      permission: false,
      mode: 'scroll-follow',
      widgetVisible: true,
      position: null,
      hasKey: false,
      uiLocale: 'vi',
      theme: 'dark',
      uiFontScale: 'md',
      fabSize: 1.0,
      fabMascot: 'default'
    };

    let currentMascotState = 'idle'; // 'idle' | 'thinking' | 'done'
    let doneStateTimer = null;
    let prevBusyState = false;
    const VALID_THEMES = ['polyglot-owl', 'babel-cat', 'globe-fox', 'lingo-parrot', 'robo-babel'];

    function updateMascotVisual(stateOverride) {
      if (stateOverride) currentMascotState = stateOverride;
      const imgEl = mascotImg || container.querySelector('#wmt-mascot-img');
      const svgEl = defaultSvg || container.querySelector('#wmt-default-svg');
      const fabBtn = fab || container.querySelector('#wmt-fab');
      const badgeEl = badge || container.querySelector('#wmt-badge');
      if (!imgEl || !svgEl || !fabBtn) return;

      const mascotTheme = (typeof widgetState.fabMascot === 'string' && widgetState.fabMascot) ? widgetState.fabMascot : 'default';

      fabBtn.classList.remove('state-idle', 'state-thinking', 'state-done');
      fabBtn.classList.add(`state-${currentMascotState}`);

      if (badgeEl) {
        badgeEl.classList.toggle('busy', currentMascotState === 'thinking');
        badgeEl.classList.toggle('done', currentMascotState === 'done');
      }

      if (mascotTheme !== 'default' && VALID_THEMES.includes(mascotTheme)) {
        fabBtn.classList.add('has-mascot');
        const stateName = (currentMascotState === 'thinking') ? 'thinking'
                        : (currentMascotState === 'done') ? 'done'
                        : 'idle';
        const fallbackCandidates = [...new Set([
          `icons/mascots/${mascotTheme}/${stateName}.png`,
          (currentMascotState === 'thinking') ? `icons/mascots/${mascotTheme}-thinking.png`
            : (currentMascotState === 'done') ? `icons/mascots/${mascotTheme}-done.png`
            : `icons/mascots/${mascotTheme}.png`,
          `icons/mascots/${mascotTheme}.png`
        ])];

        try {
          const getUrl = (p) => (typeof chrome !== 'undefined' && chrome.runtime?.getURL)
            ? chrome.runtime.getURL(p)
            : p;
          let loadAttempt = 0;
          const targetUrl = getUrl(fallbackCandidates[0]);
          if (imgEl.src !== targetUrl) {
            imgEl.src = targetUrl;
          }
          imgEl.style.display = 'block';
          svgEl.style.display = 'none';
          imgEl.onerror = () => {
            loadAttempt++;
            if (loadAttempt < fallbackCandidates.length) {
              try {
                imgEl.src = getUrl(fallbackCandidates[loadAttempt]);
                return;
              } catch {}
            }
            imgEl.onerror = null;
            fabBtn.classList.remove('has-mascot');
            imgEl.style.display = 'none';
            svgEl.style.display = 'block';
          };
        } catch {
          fabBtn.classList.remove('has-mascot');
          imgEl.style.display = 'none';
          svgEl.style.display = 'block';
        }
      } else {
        fabBtn.classList.remove('has-mascot');
        imgEl.style.display = 'none';
        svgEl.style.display = 'block';
      }
    }

    function wmtT(key, params) {
      if (typeof window !== 'undefined' && window.__wmtI18n && typeof window.__wmtI18n.t === 'function') {
        return window.__wmtI18n.t(currentUiLocale, key, params);
      }
      return WIDGET_FALLBACK_LABELS[key] || key;
    }
    widgetTHook = wmtT;

    function isConsentEffectiveOn() {
      return widgetState.effective === 'on' && widgetState.dataConsentAccepted === true;
    }

    function renderWidgetI18n() {
      if (closeBtn) closeBtn.setAttribute('aria-label', wmtT('widget_close_label'));
      if (fabHideBtn) {
        fabHideBtn.setAttribute('aria-label', wmtT('widget_hide_label'));
        fabHideBtn.setAttribute('title', wmtT('widget_hide_label'));
      }
      if (statusLbl) statusLbl.textContent = wmtT('widget_status_label');
      if (modelLbl) modelLbl.textContent = wmtT('widget_model_label');
      if (modelSelect) modelSelect.setAttribute('aria-label', wmtT('widget_model_label'));
      if (modeTextScroll) modeTextScroll.textContent = wmtT('widget_mode_scroll');
      if (modeTextFull) modeTextFull.textContent = wmtT('widget_mode_full');
      if (translateBtn) translateBtn.textContent = wmtT('widget_btn_translate');
      if (restoreBtn) restoreBtn.textContent = wmtT('widget_btn_restore');
      if (hintEl) hintEl.textContent = wmtT('widget_hint');
      const isEffectiveOn = isConsentEffectiveOn();
      if (statusTag) statusTag.textContent = isEffectiveOn ? wmtT('widget_status_on') : wmtT('widget_status_off');
      if (toggleTabBtn) toggleTabBtn.textContent = isEffectiveOn ? wmtT('widget_toggle_tab_on') : wmtT('widget_toggle_tab_off');
    }

    function refreshWidgetProgress() {
      if (!isPanelOpen || !progressEl) {
        if (progressEl && progressEl.style.display !== 'none') {
          progressEl.style.display = 'none';
          progressEl.classList.remove('is-error');
        }
        return;
      }
      const st = lastTranslateStatus || {};
      const running = isTranslating || scrollSession.watching;
      if (st.state === 'error' && st.error) {
        const code = st.error.code ? `[${st.error.code}] ` : '';
        const msg = st.error.message ? String(st.error.message).slice(0, 140) : '';
        progressEl.textContent = (code + msg).trim() || 'Error';
        progressEl.classList.add('is-error');
        progressEl.style.display = 'block';
        return;
      }
      if (!running) {
        progressEl.style.display = 'none';
        progressEl.classList.remove('is-error');
        return;
      }
      const applied = st.totalApplied || 0;
      const collected = st.totalCollected || 0;
      const failed = st.totalFailed || 0;
      let text = collected > 0
        ? wmtT('detail_translating_nodes', { applied, collected })
        : wmtT('status_translating');
      if (failed > 0) text += ' ' + wmtT('status_failed_count', { count: failed });
      if (st.lastError && st.lastError.code) text += ` [${st.lastError.code}]`;
      progressEl.textContent = text;
      progressEl.classList.toggle('is-error', Boolean(st.lastError && st.lastError.code));
      progressEl.style.display = 'block';
    }
    widgetProgressIntervalId = setInterval(refreshWidgetProgress, 800);

    fabBusySetter = (busy) => {
      const f = fab || container.querySelector('#wmt-fab');
      const b = badge || container.querySelector('#wmt-badge');
      if (f) f.classList.toggle('busy', busy);
      if (b) b.classList.toggle('busy', busy);

      if (busy) {
        if (doneStateTimer) { clearTimeout(doneStateTimer); doneStateTimer = null; }
        updateMascotVisual('thinking');
      } else if (prevBusyState && !busy) {
        if (lastTranslateStatus && lastTranslateStatus.state === 'error') {
          if (doneStateTimer) { clearTimeout(doneStateTimer); doneStateTimer = null; }
          updateMascotVisual('idle');
        } else {
          updateMascotVisual('done');
          if (doneStateTimer) clearTimeout(doneStateTimer);
          doneStateTimer = setTimeout(() => {
            updateMascotVisual('idle');
            doneStateTimer = null;
          }, 3000);
        }
      } else if (!doneStateTimer) {
        updateMascotVisual('idle');
      }
      prevBusyState = Boolean(busy);
      if (isPanelOpen) refreshWidgetProgress();
    };
    updateFabBusy();
    renderWidgetI18n();

    function clampHostToViewport(x, y) {
      const fabRect = fab && typeof fab.getBoundingClientRect === 'function' ? fab.getBoundingClientRect() : null;
      const haloPad = fab && fab.classList && fab.classList.contains('has-mascot') ? 8 : 0;
      const fabW = Math.max(44, Math.ceil((fab && fab.offsetWidth) || (fabRect && fabRect.width) || 52)) + haloPad;
      const fabH = Math.max(44, Math.ceil((fab && fab.offsetHeight) || (fabRect && fabRect.height) || 52)) + haloPad;
      const margin = haloPad;
      const maxX = Math.max(margin, window.innerWidth - fabW - margin);
      const maxY = Math.max(margin, window.innerHeight - fabH - margin);
      return {
        x: Math.max(margin, Math.min(maxX, x)),
        y: Math.max(margin, Math.min(maxY, y))
      };
    }

    function updatePanelPosition() {
      if (!isPanelOpen || !panel || !fab) return;
      panel.style.marginLeft = '';
      panel.style.marginRight = '';

      const fabRect = fab.getBoundingClientRect();
      let fsScale = 1;
      try {
        fsScale = parseFloat(getComputedStyle(host).getPropertyValue('--wmt-fs-scale')) || 1;
      } catch {}
      const panelWidth = (panel.offsetWidth || 280) * fsScale;
      const panelHeight = (panel.offsetHeight || 300) * fsScale;

      const spaceAbove = fabRect.top;
      const spaceBelow = window.innerHeight - fabRect.bottom;

      // Drop down if not enough room above and more room below
      const placeDown = (spaceAbove < panelHeight + 15) && (spaceBelow >= spaceAbove);
      panel.classList.toggle('placement-below', placeDown);

      // Cap panel max-height dynamically to actual available vertical space
      const availVert = placeDown ? spaceBelow : spaceAbove;
      if (availVert > 0) {
        const avail = Math.floor((availVert - 18) / fsScale);
        const maxViewportH = Math.floor((window.innerHeight - 80) / fsScale);
        const dynamicMaxH = Math.max(Math.min(160, avail), Math.min(maxViewportH, avail));
        panel.style.maxHeight = Math.max(0, dynamicMaxH) + 'px';
      }

      // Align left if placing to the left would overflow the left viewport edge
      const spaceLeft = fabRect.right;
      const spaceRight = window.innerWidth - fabRect.left;
      const wouldOverflowLeft = (fabRect.right - panelWidth) < 10;
      const canFitRight = spaceRight >= panelWidth;
      const alignLeft = wouldOverflowLeft && (canFitRight || spaceRight >= spaceLeft);
      panel.classList.toggle('placement-align-left', alignLeft);

      // Clamp horizontal projection inside [8px, window.innerWidth - 8px]
      if (alignLeft) {
        const overflowR = (fabRect.left + panelWidth) - (window.innerWidth - 8);
        if (overflowR > 0) {
          const maxShift = Math.max(0, fabRect.left - 8);
          const shift = Math.min(overflowR, maxShift);
          if (shift > 0) panel.style.marginLeft = (-Math.ceil(shift / fsScale)) + 'px';
        }
      } else {
        const overflowL = 8 - (fabRect.right - panelWidth);
        if (overflowL > 0) {
          const maxShift = Math.max(0, (window.innerWidth - 8) - fabRect.right);
          const shift = Math.min(overflowL, maxShift);
          if (shift > 0) panel.style.marginRight = (-Math.ceil(shift / fsScale)) + 'px';
        }
      }
    }

    function setPanelVisibility(open) {
      isPanelOpen = Boolean(open);
      panel.style.display = isPanelOpen ? 'flex' : 'none';
      if (fab) fab.setAttribute('aria-expanded', isPanelOpen ? 'true' : 'false');
      if (isPanelOpen) {
        renderWidgetI18n();
        refreshWidgetProgress();
        updatePanelPosition();
        requestAnimationFrame(updatePanelPosition);
      } else {
        refreshWidgetProgress();
      }
    }

    let lastPresentationTime = 0;

    function applyState(st) {
      if (!st) return;
      const wasAutoStart = widgetState.autoStart === true;
      if (st.isPresentation) {
        lastPresentationTime = Date.now();
      }
      const isStaleQuery = (Date.now() - lastPresentationTime < 3000) && !st.isPresentation && (st.fabMascot !== undefined || st.fabSize !== undefined);
      const effectiveSt = isStaleQuery
        ? { ...st, fabMascot: widgetState.fabMascot, fabSize: widgetState.fabSize }
        : st;
      widgetState = { ...widgetState, ...effectiveSt };

      if (modelSelect) {
        const curModel = st.model || widgetState.model || '';
        const list = Array.isArray(st.availableModels) && st.availableModels.length > 0
          ? st.availableModels
          : (Array.isArray(widgetState.availableModels) && widgetState.availableModels.length > 0
              ? widgetState.availableModels
              : [curModel].filter(Boolean));
        if (list.length > 0) {
          const showFavHint = Boolean((st.showFavoritesOnly || widgetState.showFavoritesOnly) && (st.favoritesHint || widgetState.favoritesHint));
          const normalizedIds = [];
          const seen = new Set();
          for (const m of list) {
            const val = typeof m === 'string' ? m : m?.id;
            if (val && !seen.has(val)) {
              seen.add(val);
              normalizedIds.push(val);
            }
          }
          if (curModel && !seen.has(curModel)) {
            normalizedIds.push(curModel);
          }
          const optionsKey = `${showFavHint ? '1' : '0'}|${currentUiLocale}|${normalizedIds.join('\x1f')}`;
          const isModelSelectFocused = Boolean(shadow && shadow.activeElement === modelSelect);
          if (optionsKey !== lastModelOptionsKey && !isModelSelectFocused) {
            lastModelOptionsKey = optionsKey;
            modelSelect.innerHTML = '';
            if (showFavHint) {
              const hintOpt = document.createElement('option');
              hintOpt.disabled = true;
              hintOpt.textContent = `(${wmtT('fav_empty_hint_dropdown')})`;
              modelSelect.appendChild(hintOpt);
            }
            for (const val of normalizedIds) {
              const opt = document.createElement('option');
              opt.value = val;
              opt.textContent = val;
              if (val === curModel) opt.selected = true;
              modelSelect.appendChild(opt);
            }
          }
          if (!isModelSelectFocused && curModel) {
            modelSelect.value = curModel;
          }
        }
      }

      const supportedUiLocales = (typeof window !== 'undefined' && window.__wmtI18n && window.__wmtI18n.SUPPORTED_UI_LOCALES) || ['vi', 'en', 'ja', 'ko', 'zh', 'es', 'ru'];
      if (widgetState.uiLocale && supportedUiLocales.includes(widgetState.uiLocale)) {
        currentUiLocale = widgetState.uiLocale;
        renderWidgetI18n();
      }

      if (widgetState.theme && (widgetState.theme === 'dark' || widgetState.theme === 'light')) {
        currentTheme = widgetState.theme;
        host.setAttribute('data-theme', currentTheme);
      }

      if (widgetState.uiFontScale && (widgetState.uiFontScale === 'sm' || widgetState.uiFontScale === 'md' || widgetState.uiFontScale === 'lg')) {
        currentFontScale = widgetState.uiFontScale;
        host.setAttribute('data-fontscale', currentFontScale);
      }

      if (typeof widgetState.fabSize === 'number' && !Number.isNaN(widgetState.fabSize)) {
        const clampedFabSize = Math.max(0.75, Math.min(2.0, widgetState.fabSize));
        host.setAttribute('data-fabsize', String(clampedFabSize));
        if (host.style && typeof host.style.setProperty === 'function') {
          host.style.setProperty('--wmt-fab-scale', String(clampedFabSize));
        }
      }

      // Mascot Icon (WI-52)
      updateMascotVisual();

      // Effective Consent & Auto-Start Gates (only evaluated on non-presentation updates)
      if (!st.isPresentation) {
        const dataConsentAccepted = widgetState.dataConsentAccepted === true;
        const isEffectiveOn = widgetState.effective === 'on' && dataConsentAccepted;
        const autoStartRevoked = wasAutoStart && widgetState.autoStart !== true;
        if (!dataConsentAccepted || !isEffectiveOn || widgetState.permission !== true || widgetState.hasKey !== true || autoStartRevoked) {
          if (autoStartTimer) {
            clearTimeout(autoStartTimer);
            autoStartTimer = null;
          }
          autoStartAttempted = false;
          autoStarting = false;
          updateFabBusy();
          if (isTranslating || scrollSession.active || scrollSession.watching || scrollSession.inFlight > 0) {
            cancelActiveTranslation();
          }
        }

        badge.classList.toggle('active', isEffectiveOn);
        statusTag.textContent = isEffectiveOn ? wmtT('widget_status_on') : wmtT('widget_status_off');
        statusTag.classList.toggle('on', isEffectiveOn);

        toggleTabBtn.textContent = isEffectiveOn ? wmtT('widget_toggle_tab_on') : wmtT('widget_toggle_tab_off');
        toggleTabBtn.classList.toggle('active', isEffectiveOn);

        // Mode
        const activeMode = widgetState.mode || 'scroll-follow';
        currentMode = activeMode;
        modeRadios.forEach((r) => {
          r.checked = r.value === activeMode;
        });
      }

      // Visibility
      if (widgetState.widgetVisible === false) {
        host.style.display = 'none';
        return;
      }
      host.style.display = 'block';

      // Position (skip while actively dragging so focus/state pushes never snap mid-drag)
      if (!isDragging && widgetState.position && typeof widgetState.position.x === 'number' && typeof widgetState.position.y === 'number') {
        const clamped = clampHostToViewport(widgetState.position.x, widgetState.position.y);
        host.style.left = clamped.x + 'px';
        host.style.top = clamped.y + 'px';
        host.style.right = 'auto';
        host.style.bottom = 'auto';
      }
      if (isPanelOpen) {
        updatePanelPosition();
        refreshWidgetProgress();
      }

      // Warnings
      if (widgetState.dataConsentAccepted === false || widgetState.reason === 'consent_required') {
        warnMsg.textContent = wmtT('err_data_consent_required');
        warnMsg.style.display = 'block';
      } else if (!widgetState.permission) {
        warnMsg.textContent = wmtT('widget_warn_no_perm');
        warnMsg.style.display = 'block';
      } else if (!widgetState.hasKey) {
        warnMsg.textContent = wmtT('widget_warn_no_key');
        warnMsg.style.display = 'block';
      } else {
        warnMsg.style.display = 'none';
      }
    }

    function checkAutoStart(st) {
      if (__wmtHalted || !__wmtValidContext()) { __wmtHaltStale(); return; }
      if (autoStartAttempted) return;

      if (!st || !st.autoStart || userRestored) return;
      // Defensive gates mirror the SW WIDGET_GET_STATE gate: never auto-start
      // when consent is off, permission/key is missing, or context is stale.
      // Effective consent is required (missing field means not enabled).
      if (st.effective !== 'on') return;
      if (('dataConsentAccepted' in st && st.dataConsentAccepted !== true) || st.reason === 'consent_required') return;
      if (st.hasKey !== true) return;
      if (st.permission !== true) return;
      if (location.protocol !== 'http:' && location.protocol !== 'https:') return;

      // Consume the one-shot attempt only once a valid enabled state is ready
      // to schedule: an initial disabled (no_key/no_permission/site-off)
      // response must not block a later enabled push, because the
      // WIDGET_STATE_CHANGED re-query requires !autoStartAttempted.
      autoStartAttempted = true;
      autoStarting = true;
      updateFabBusy();

      autoStartTimer = setTimeout(() => {
        autoStartTimer = null;
        try {
          if (__wmtHalted || !__wmtValidContext()) {
            autoStarting = false;
            updateFabBusy();
            __wmtHaltStale();
            return;
          }
          if (userRestored) {
            autoStarting = false;
            updateFabBusy();
            return;
          }
          if (isTranslating || scrollSession.watching) {
            autoStarting = false;
            updateFabBusy();
            return;
          }
          if (!lastTranslateStatus) {
            autoStarting = false;
            updateFabBusy();
            return;
          }

          // Re-check the latest state: permission/hasKey/autoStart may have
          // changed during the settle interval while effective stayed on.
          // A failed re-check must not start and must leave auto-start
          // retryable for a later complete positive update.
          const latest = widgetState || st || {};
          if (
            !latest.autoStart ||
            latest.effective !== 'on' ||
            ('dataConsentAccepted' in latest && latest.dataConsentAccepted !== true) ||
            latest.reason === 'consent_required' ||
            latest.hasKey !== true ||
            latest.permission !== true
          ) {
            autoStartAttempted = false;
            autoStarting = false;
            updateFabBusy();
            return;
          }
          if (location.protocol !== 'http:' && location.protocol !== 'https:') {
            autoStartAttempted = false;
            autoStarting = false;
            updateFabBusy();
            return;
          }
          const targetMode = latest.mode || 'scroll-follow';
          currentMode = targetMode;
          lastTranslateStatus.mode = targetMode;

          // Auto-start scheduled window elapsed: hand over to in-flight translation
          autoStarting = false;
          updateFabBusy();

          if (targetMode === 'scroll-follow') {
            startScrollFollowSession(latest);
          } else {
            executeTranslation(latest).catch((e) => {
              if (__wmtInvalidatedErr(e)) __wmtHaltStale();
            });
          }
        } catch (err) {
          autoStarting = false;
          updateFabBusy();
          if (__wmtInvalidatedErr(err)) { __wmtHaltStale(); return; }
          try { console.error('[WebMCP Translator] auto-start failed:', err && err.message ? err.message : err); } catch {}
          try {
            if (lastTranslateStatus) {
              lastTranslateStatus.error = { code: 'AUTOSTART_FAILED', message: String((err && err.message) || err) };
            }
          } catch {}
        }
      }, AUTO_SETTLE_MS);
    }

    function queryState() {
      if (__wmtHalted || !__wmtValidContext()) { __wmtHaltStale(); return; }
      const mySeq = ++widgetQuerySeq;
      try {
        chrome.runtime.sendMessage({ action: 'WIDGET_GET_STATE' }, (resp) => {
          try {
            if (chrome.runtime && chrome.runtime.lastError) {
              const leMsg = chrome.runtime.lastError.message || '';
              if (/extension context invalidated|context invalidated/i.test(leMsg)) { __wmtHaltStale(); return; }
              // Stale transport failure: a newer query or pushed state already
              // supersedes this reply; the latest request owns bounded retries.
              if (mySeq < widgetQuerySeq) return;
              // Transient SW-side failure (e.g. startup race): retry boundedly
              // so a fresh load still auto-starts without manual interaction.
              if (!autoStartAttempted && autoStartQueryRetries < AUTO_QUERY_MAX_RETRIES && !__wmtHalted && __wmtValidContext()) {
                autoStartQueryRetries++;
                setTimeout(queryState, AUTO_QUERY_RETRY_MS);
              }
              return;
            }
          } catch (e) { if (__wmtInvalidatedErr(e)) { __wmtHaltStale(); return; } return; }
          // Ignore out-of-order replies older than the latest query or a newer
          // pushed state; only the latest authoritative response may apply.
          if (mySeq < widgetQuerySeq) return;
          if (resp && !resp.error) {
            autoStartQueryRetries = 0;
            applyState(resp);
            checkAutoStart(resp);
          } else if (resp && resp.error && !autoStartAttempted && autoStartQueryRetries < AUTO_QUERY_MAX_RETRIES && !__wmtHalted && __wmtValidContext()) {
            autoStartQueryRetries++;
            setTimeout(queryState, AUTO_QUERY_RETRY_MS);
          }
        });
      } catch (e) { if (__wmtInvalidatedErr(e)) __wmtHaltStale(); }
    }

    // Drag implementation using Pointer Events
    let dragStartX = 0;
    let dragStartY = 0;
    let initialHostLeft = 0;
    let initialHostTop = 0;
    let pointerCapturedId = null;
    let dragRafId = null;
    let dragTargetX = 0;
    let dragTargetY = 0;
    let handledByPointerUp = false;

    function cancelPendingDragRaf() {
      if (dragRafId !== null) {
        try { cancelAnimationFrame(dragRafId); } catch {}
        dragRafId = null;
      }
    }

    function applyHostPosition(x, y) {
      const clamped = clampHostToViewport(x, y);
      host.style.left = clamped.x + 'px';
      host.style.top = clamped.y + 'px';
      host.style.right = 'auto';
      host.style.bottom = 'auto';
      if (isPanelOpen) {
        updatePanelPosition();
      }
      return clamped;
    }

    fab.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      isDragging = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      const rect = host.getBoundingClientRect();
      initialHostLeft = rect.left;
      initialHostTop = rect.top;
      dragTargetX = rect.left;
      dragTargetY = rect.top;
      pointerCapturedId = e.pointerId;
      try {
        fab.setPointerCapture(e.pointerId);
      } catch {}
    });

    fab.addEventListener('pointermove', (e) => {
      if (pointerCapturedId === null || e.pointerId !== pointerCapturedId) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (!isDragging && Math.hypot(dx, dy) > 5) {
        isDragging = true;
      }
      if (isDragging) {
        dragTargetX = initialHostLeft + dx;
        dragTargetY = initialHostTop + dy;
        if (dragRafId === null) {
          dragRafId = requestAnimationFrame(() => {
            dragRafId = null;
            applyHostPosition(dragTargetX, dragTargetY);
          });
        }
      }
    });

    function finishDrag(e) {
      if (pointerCapturedId === null || e.pointerId !== pointerCapturedId) return;
      const wasDragging = isDragging;
      const pid = pointerCapturedId;
      pointerCapturedId = null;
      isDragging = false;
      cancelPendingDragRaf();
      try {
        fab.releasePointerCapture(pid);
      } catch {}
      handledByPointerUp = true;
      setTimeout(() => { handledByPointerUp = false; }, 0);

      if (wasDragging) {
        const clamped = applyHostPosition(dragTargetX, dragTargetY);
        widgetState.position = { x: clamped.x, y: clamped.y };
        __wmtFire({
          action: 'WIDGET_SET_POSITION',
          x: clamped.x,
          y: clamped.y
        });
      } else {
        setPanelVisibility(!isPanelOpen);
      }
    }

    function abortDrag() {
      const wasDragging = isDragging;
      const pid = pointerCapturedId;
      pointerCapturedId = null;
      isDragging = false;
      cancelPendingDragRaf();
      if (pid !== null) {
        try { fab.releasePointerCapture(pid); } catch {}
      }
      if (wasDragging) {
        if (widgetState.position && typeof widgetState.position.x === 'number' && typeof widgetState.position.y === 'number') {
          applyHostPosition(widgetState.position.x, widgetState.position.y);
        } else {
          host.style.left = '';
          host.style.top = '';
          host.style.right = '16px';
          host.style.bottom = '16px';
          if (isPanelOpen) updatePanelPosition();
        }
      }
    }

    fab.addEventListener('pointerup', finishDrag);
    fab.addEventListener('pointercancel', abortDrag);
    fab.addEventListener('lostpointercapture', abortDrag);
    fab.addEventListener('click', () => {
      if (handledByPointerUp) return;
      setPanelVisibility(!isPanelOpen);
    });

    // Keyboard navigation: Enter/Space toggles panel, Escape closes panel/drag, Arrows move
    fab.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setPanelVisibility(!isPanelOpen);
      } else if (e.key === 'Escape') {
        if (isPanelOpen) {
          e.preventDefault();
          setPanelVisibility(false);
        }
      } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const rect = host.getBoundingClientRect();
        let curX = rect.left;
        let curY = rect.top;
        const step = 10;
        if (e.key === 'ArrowUp') curY -= step;
        if (e.key === 'ArrowDown') curY += step;
        if (e.key === 'ArrowLeft') curX -= step;
        if (e.key === 'ArrowRight') curX += step;
        applyHostPosition(curX, curY);
      }
    });

    fab.addEventListener('keyup', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const rect = host.getBoundingClientRect();
        const x = Math.round(rect.left);
        const y = Math.round(rect.top);
        widgetState.position = { x, y };
        __wmtFire({
          action: 'WIDGET_SET_POSITION',
          x,
          y
        });
      }
    });

    // Escape inside panel closes it and returns focus to FAB
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isPanelOpen) {
        e.preventDefault();
        e.stopPropagation();
        setPanelVisibility(false);
        try { fab.focus(); } catch {}
      }
    });

    // Clicking outside the floating widget dismisses the open panel
    document.addEventListener('pointerdown', (e) => {
      if (!isPanelOpen) return;
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      if (path.includes(host) || e.target === host) return;
      setPanelVisibility(false);
    }, true);

    closeBtn.addEventListener('click', () => setPanelVisibility(false));

    // Floating icon hide button ('X') — immediately hides from page and persists preference
    if (fabHideBtn) {
      fabHideBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        setPanelVisibility(false);
        host.style.display = 'none';
        widgetState.widgetVisible = false;
        try {
          __wmtFire({
            action: 'WIDGET_SET_VISIBLE',
            visible: false
          });
        } catch {}
      });
      fabHideBtn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
      });
    }

    // Single merged window resize handler: re-clamp custom/overflowing FAB and re-place open panel
    window.addEventListener('resize', () => {
      if (host.style.display !== 'none') {
        const rect = host.getBoundingClientRect();
        const clamped = clampHostToViewport(rect.left, rect.top);
        if (clamped.x !== rect.left || clamped.y !== rect.top) {
          host.style.left = clamped.x + 'px';
          host.style.top = clamped.y + 'px';
          host.style.right = 'auto';
          host.style.bottom = 'auto';
        }
      }
      if (isPanelOpen) {
        updatePanelPosition();
      }
    });

    // Tab ON/OFF toggle: sends WIDGET_SET_ENABLED (stale-safe)
    toggleTabBtn.addEventListener('click', () => {
      if (__wmtHalted || !__wmtValidContext()) { __wmtHaltStale(); return; }
      const targetEnabled = !isConsentEffectiveOn();
      try {
        chrome.runtime.sendMessage({
          action: 'WIDGET_SET_ENABLED',
          enabled: targetEnabled
        }, (resp) => {
          try {
            if (chrome.runtime && chrome.runtime.lastError) {
              if (/extension context invalidated|context invalidated/i.test(chrome.runtime.lastError.message || '')) { __wmtHaltStale(); return; }
              return;
            }
          } catch (e) { if (__wmtInvalidatedErr(e)) { __wmtHaltStale(); return; } return; }
          if (resp && resp.error) {
            warnMsg.textContent = resp.error.code === 'PERMISSION_REQUIRED'
              ? wmtT('widget_warn_no_perm')
              : (resp.error.message || resp.error.code || 'Error');
            warnMsg.style.display = 'block';
            return;
          }
          applyState(resp);
          if (!targetEnabled) {
            // Turning OFF restores the original page text (not just stopping)
            try {
              restore();
            } catch {
              stopScrollFollowSession(true);
              __wmtFire({ action: 'CANCEL_PENDING', epoch });
            }
          } else if (isConsentEffectiveOn()) {
            // Turning ON starts translating immediately (scroll-aware), same as translate now
            try {
              if (currentMode === 'scroll-follow' || widgetState.mode === 'scroll-follow') {
                startScrollFollowSession(widgetState);
              } else {
                executeTranslation(widgetState).catch((e) => {
                  if (__wmtInvalidatedErr(e)) __wmtHaltStale();
                });
              }
            } catch (err) {
              if (__wmtInvalidatedErr(err)) { __wmtHaltStale(); return; }
              try { console.error('[WebMCP Translator] widget enable-start failed:', err && err.message ? err.message : err); } catch {}
            }
          }
        });
      } catch (e) { if (__wmtInvalidatedErr(e)) __wmtHaltStale(); }
    });

    // Mode Selector: sends WIDGET_SET_MODE (stale-safe)
    modeRadios.forEach((r) => {
      r.addEventListener('change', () => {
        if (__wmtHalted || !__wmtValidContext()) { __wmtHaltStale(); return; }
        if (r.checked) {
          const selectedMode = r.value;
          try {
            chrome.runtime.sendMessage({
              action: 'WIDGET_SET_MODE',
              mode: selectedMode
            }, (resp) => {
              try {
                if (chrome.runtime && chrome.runtime.lastError) {
                  if (/extension context invalidated|context invalidated/i.test(chrome.runtime.lastError.message || '')) { __wmtHaltStale(); return; }
                  return;
                }
              } catch (e) { if (__wmtInvalidatedErr(e)) { __wmtHaltStale(); return; } return; }
              if (resp && !resp.error) {
                currentMode = selectedMode;
                widgetState.mode = selectedMode;
                lastTranslateStatus.mode = selectedMode;
                if (selectedMode === 'scroll-follow' && isConsentEffectiveOn()) {
                  startScrollFollowSession(widgetState);
                } else if (selectedMode === 'full') {
                  stopScrollFollowSession(true);
                }
              }
            });
          } catch (e) { if (__wmtInvalidatedErr(e)) __wmtHaltStale(); }
        }
      });
    });

    if (modelSelect) {
      modelSelect.addEventListener('change', () => {
        if (__wmtHalted || !__wmtValidContext()) { __wmtHaltStale(); return; }
        const selectedModel = modelSelect.value;
        if (!selectedModel) return;
        try {
          chrome.runtime.sendMessage({
            action: 'WIDGET_SET_MODE',
            mode: currentMode,
            model: selectedModel
          }, (resp) => {
            try {
              if (chrome.runtime && chrome.runtime.lastError) {
                if (/extension context invalidated|context invalidated/i.test(chrome.runtime.lastError.message || '')) { __wmtHaltStale(); return; }
                return;
              }
            } catch (e) { if (__wmtInvalidatedErr(e)) { __wmtHaltStale(); return; } return; }
            if (resp && !resp.error) {
              widgetState.model = selectedModel;
              if (scrollSession.active) {
                startScrollFollowSession(widgetState);
              } else if (isTranslating) {
                cancelActiveTranslation();
              }
            }
          });
        } catch (e) { if (__wmtInvalidatedErr(e)) __wmtHaltStale(); }
      });
    }

    // Translate Now Button
    translateBtn.addEventListener('click', () => {
      if (__wmtHalted || !__wmtValidContext()) { __wmtHaltStale(); return; }
      setPanelVisibility(false);
      if (currentMode === 'scroll-follow') {
        startScrollFollowSession({ ...widgetState, force: true });
      } else {
        executeTranslation({ ...widgetState, force: true }).catch((e) => {
          if (__wmtInvalidatedErr(e)) __wmtHaltStale();
        });
      }
    });

    // Restore Button
    restoreBtn.addEventListener('click', () => {
      setPanelVisibility(false);
      restore();
    });

    // Coalesced Focus & Visibility re-query (prevents duplicate IPC & select dropdown teardown)
    let focusQueryTimer = null;
    function scheduleFocusQuery() {
      if (__wmtHalted || !__wmtValidContext()) return;
      if (focusQueryTimer !== null) return;
      focusQueryTimer = setTimeout(() => {
        focusQueryTimer = null;
        if (__wmtHalted || !__wmtValidContext()) return;
        queryState();
      }, 250);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') scheduleFocusQuery();
    });
    window.addEventListener('focus', scheduleFocusQuery);

    // Append to document.documentElement
    document.documentElement.appendChild(host);
    queryState();

    // Listen for push notifications (re-evaluate auto-start when consent /

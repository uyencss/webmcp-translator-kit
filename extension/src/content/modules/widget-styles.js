// WebMCP Translator Kit — Content Script Module: Floating Widget Shadow DOM Styles
// Architecture Contract: Compiled into extension/src/content.js via scripts/sync-content.mjs
// Content scripts run in an isolated world; modules share file-level closure scope.

  const WIDGET_SHADOW_CSS = `
      :host {
        all: initial;
        color-scheme: dark;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 13px;
        --wmt-fs-scale: 1;
        --wmt-fab-scale: 1;
        color: #f4f4f5;
        --wmt-panel-bg: #121318;
        --wmt-text-title: #f4f4f5;
        --wmt-text-body: #f4f4f5;
        --wmt-text-secondary: #a1a1aa;
        --wmt-text-muted: #71717a;
        --wmt-border: rgba(255, 255, 255, 0.08);
        --wmt-surface: rgba(255, 255, 255, 0.04);
        --wmt-surface-hover: rgba(255, 255, 255, 0.09);
        --wmt-mode-bg: rgba(255, 255, 255, 0.03);
        --wmt-mode-border: rgba(255, 255, 255, 0.06);
        --wmt-shadow: 0 4px 16px -2px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      }
      :host([data-fontscale="sm"]) {
        font-size: 11.5px;
        --wmt-fs-scale: 0.9;
      }
      :host([data-fontscale="sm"]) .wmt-panel {
        font-size: 11.5px;
        padding: 11px;
        gap: 8px;
      }
      :host([data-fontscale="sm"]) .wmt-title {
        font-size: 12.5px;
      }
      :host([data-fontscale="sm"]) .wmt-switch-btn,
      :host([data-fontscale="sm"]) .wmt-action-btn,
      :host([data-fontscale="sm"]) .wmt-model-select {
        font-size: 11px;
        padding: 5px 10px;
      }
      :host([data-fontscale="md"]) {
        font-size: 13px;
        --wmt-fs-scale: 1;
      }
      :host([data-fontscale="lg"]) {
        font-size: 15px;
        --wmt-fs-scale: 1.15;
      }
      :host([data-fontscale="lg"]) .wmt-panel {
        font-size: 15px;
        padding: 16px;
        gap: 12px;
      }
      :host([data-fontscale="lg"]) .wmt-title {
        font-size: 16px;
      }
      :host([data-fontscale="lg"]) .wmt-switch-btn,
      :host([data-fontscale="lg"]) .wmt-action-btn,
      :host([data-fontscale="lg"]) .wmt-model-select {
        font-size: 13.5px;
        padding: 7px 14px;
      }
      :host([data-theme="light"]) {
        color-scheme: light;
        color: #0f172a;
        --wmt-panel-bg: #ffffff;
        --wmt-text-title: #0f172a;
        --wmt-text-body: #1e293b;
        --wmt-text-secondary: #475569;
        --wmt-text-muted: #64748b;
        --wmt-border: rgba(0, 0, 0, 0.1);
        --wmt-surface: rgba(0, 0, 0, 0.04);
        --wmt-surface-hover: rgba(0, 0, 0, 0.08);
        --wmt-mode-bg: rgba(0, 0, 0, 0.02);
        --wmt-mode-border: rgba(0, 0, 0, 0.08);
        --wmt-shadow: 0 4px 16px -2px rgba(0, 0, 0, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.8);
      }
      *, *::before, *::after {
        box-sizing: border-box;
      }
      .wmt-btn {
        width: calc(44px * var(--wmt-fab-scale, 1));
        height: calc(44px * var(--wmt-fab-scale, 1));
        border-radius: 50%;
        background: #3b82f6;
        color: #ffffff;
        border: none;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);
        cursor: grab;
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
        touch-action: none;
        user-select: none;
        transition: transform 0.15s ease, background-color 0.2s;
        outline: none;
      }
      .wmt-btn svg {
        width: calc(22px * var(--wmt-fab-scale, 1));
        height: calc(22px * var(--wmt-fab-scale, 1));
      }
      .wmt-mascot-img {
        width: 100%;
        height: 100%;
        border-radius: 0;
        object-fit: contain;
        pointer-events: none;
        user-select: none;
        transition: transform 0.15s ease;
        filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.28));
      }
      .wmt-btn.has-mascot {
        background: transparent !important;
        box-shadow: none !important;
        border: none !important;
        border-radius: 0 !important;
        width: calc(52px * var(--wmt-fab-scale, 1));
        height: calc(52px * var(--wmt-fab-scale, 1));
      }
      .wmt-btn.has-mascot .wmt-badge {
        display: none !important;
      }
      .wmt-btn.has-mascot:hover {
        background: transparent !important;
      }
      .wmt-btn.has-mascot:hover .wmt-mascot-img {
        transform: scale(1.08);
        filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.38));
      }
      .wmt-btn.has-mascot:focus-visible {
        outline: 2px solid #93c5fd !important;
        outline-offset: 4px;
        border-radius: 50% !important;
      }
      .wmt-btn.has-mascot:active {
        background: transparent !important;
        box-shadow: none !important;
      }
      .wmt-btn.has-mascot:active .wmt-mascot-img {
        transform: scale(0.95);
      }
      .wmt-btn.busy .wmt-mascot-img,
      .wmt-btn.state-thinking .wmt-mascot-img {
        animation: wmtMascotThinking 1.1s ease-in-out infinite;
      }
      .wmt-btn.state-idle .wmt-mascot-img {
        animation: wmtMascotIdle 3.5s ease-in-out infinite;
      }
      .wmt-btn.state-done .wmt-mascot-img {
        animation: wmtMascotDone 0.6s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      }

      /* Halo Orbit Ring with Animated Dot */
      .wmt-halo {
        position: absolute;
        top: -8px;
        left: -8px;
        right: -8px;
        bottom: -8px;
        border-radius: 50%;
        pointer-events: none;
        display: none;
        transition: all 0.3s ease;
      }
      .wmt-btn.has-mascot .wmt-halo {
        display: block;
      }
      .wmt-halo-ring {
        position: absolute;
        inset: 0;
        border-radius: 50%;
        border: 1.5px solid rgba(139, 92, 246, 0.35);
        box-shadow: 0 0 12px rgba(139, 92, 246, 0.2);
        transition: border-color 0.3s, box-shadow 0.3s;
      }
      .wmt-halo-orbit {
        position: absolute;
        inset: 0;
        border-radius: 50%;
        animation: wmtHaloOrbit 3.5s linear infinite;
        transform-origin: center center;
      }
      .wmt-halo-dot {
        position: absolute;
        top: -4px;
        left: 50%;
        transform: translateX(-50%);
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #a78bfa;
        box-shadow: 0 0 8px #a78bfa, 0 0 14px #8b5cf6;
        transition: background 0.3s, box-shadow 0.3s;
      }

      /* Halo State Variations */
      .wmt-btn.has-mascot.state-idle .wmt-halo-ring {
        border-color: rgba(167, 139, 250, 0.4);
        box-shadow: 0 0 10px rgba(167, 139, 250, 0.25);
      }
      .wmt-btn.has-mascot.state-idle .wmt-halo-dot {
        background: #c4b5fd;
        box-shadow: 0 0 8px #c4b5fd, 0 0 14px #a78bfa;
      }
      .wmt-btn.has-mascot.busy .wmt-halo-ring,
      .wmt-btn.has-mascot.state-thinking .wmt-halo-ring {
        border-color: rgba(56, 189, 248, 0.85);
        box-shadow: 0 0 18px rgba(56, 189, 248, 0.5);
      }
      .wmt-btn.has-mascot.busy .wmt-halo-orbit,
      .wmt-btn.has-mascot.state-thinking .wmt-halo-orbit {
        animation-duration: 1.1s;
      }
      .wmt-btn.has-mascot.busy .wmt-halo-dot,
      .wmt-btn.has-mascot.state-thinking .wmt-halo-dot {
        background: #38bdf8;
        box-shadow: 0 0 10px #38bdf8, 0 0 20px #0ea5e9;
      }
      .wmt-btn.has-mascot.state-done .wmt-halo-ring {
        border-color: rgba(16, 185, 129, 0.85);
        box-shadow: 0 0 20px rgba(16, 185, 129, 0.5);
      }
      .wmt-btn.has-mascot.state-done .wmt-halo-orbit {
        animation-duration: 0.8s;
      }
      .wmt-btn.has-mascot.state-done .wmt-halo-dot {
        background: #10b981;
        box-shadow: 0 0 12px #34d399, 0 0 22px #059669;
      }

      /* Floating Animated Zzz for Idle Sleep State */
      .wmt-mascot-zzz {
        display: none;
        position: absolute;
        top: -18px;
        right: -2px;
        pointer-events: none;
        user-select: none;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-weight: 800;
        color: #c4b5fd;
        text-shadow: 0 1px 3px rgba(15, 23, 42, 0.72), 0 0 6px rgba(139, 92, 246, 0.75);
        align-items: flex-end;
        gap: 2px;
      }
      .wmt-btn.has-mascot.state-idle .wmt-mascot-zzz {
        display: flex;
      }
      .wmt-mascot-zzz span {
        display: inline-block;
        opacity: 0;
        animation: wmtFloatZzz 2.6s ease-in-out infinite;
      }
      .wmt-mascot-zzz span:nth-child(1) {
        font-size: 11px;
        animation-delay: 0s;
      }
      .wmt-mascot-zzz span:nth-child(2) {
        font-size: 14px;
        animation-delay: 0.6s;
      }
      .wmt-mascot-zzz span:nth-child(3) {
        font-size: 18px;
        animation-delay: 1.2s;
      }

      @keyframes wmtHaloOrbit {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      @keyframes wmtFloatZzz {
        0% {
          transform: translate(0, 6px) scale(0.6);
          opacity: 0;
        }
        25% {
          opacity: 0.95;
        }
        70% {
          opacity: 0.85;
        }
        100% {
          transform: translate(8px, -20px) scale(1.15);
          opacity: 0;
        }
      }
      @keyframes wmtMascotPulse {
        0%, 100% { transform: scale(1); }
        50% { transform: scale(1.12); }
      }
      @keyframes wmtMascotIdle {
        0%, 100% { transform: translateY(0px) scale(1); }
        50% { transform: translateY(-2px) scale(1.03); }
      }
      @keyframes wmtMascotThinking {
        0%, 100% { transform: scale(1) rotate(0deg); }
        25% { transform: scale(1.08) rotate(-3deg); }
        75% { transform: scale(1.08) rotate(3deg); }
      }
      @keyframes wmtMascotDone {
        0% { transform: scale(0.9); }
        50% { transform: scale(1.18); }
        100% { transform: scale(1); }
      }
      .wmt-btn:hover {
        background: #2563eb;
      }
      .wmt-btn:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
      }
      .wmt-btn:active {
        cursor: grabbing;
      }
      .wmt-badge {
        position: absolute;
        top: calc(2px * var(--wmt-fab-scale, 1));
        right: calc(2px * var(--wmt-fab-scale, 1));
        width: calc(10px * var(--wmt-fab-scale, 1));
        height: calc(10px * var(--wmt-fab-scale, 1));
        border-radius: 50%;
        border: 2px solid #ffffff;
        background: #9ca3af;
      }
      .wmt-badge.active {
        background: #10b981;
      }
      .wmt-badge.busy {
        background: #f59e0b;
        animation: wmtPulse 1s ease-in-out infinite;
      }
      .wmt-badge.done {
        background: #10b981;
        box-shadow: 0 0 6px rgba(16, 185, 129, 0.8);
      }
      @keyframes wmtPulse {
        0%, 100% { opacity: 0.5; }
        50% { opacity: 1; }
      }
      .wmt-btn.busy svg {
        animation: wmtSpin 1s linear infinite;
      }
      @keyframes wmtSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      .wmt-fab-anchor {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .wmt-fab-hide {
        position: absolute;
        top: calc(-3px * var(--wmt-fab-scale, 1));
        right: calc(-3px * var(--wmt-fab-scale, 1));
        width: calc(18px * var(--wmt-fab-scale, 1));
        height: calc(18px * var(--wmt-fab-scale, 1));
        min-width: 18px;
        min-height: 18px;
        border-radius: 50%;
        background: #1e293b;
        color: #94a3b8;
        border: 1.5px solid rgba(255, 255, 255, 0.22);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        z-index: 20;
        outline: none;
        box-sizing: border-box;
        opacity: 0;
        pointer-events: none;
        transform: scale(0.8);
        transition: opacity 0.2s ease, transform 0.15s ease, background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
      }
      .wmt-fab-anchor:hover .wmt-fab-hide,
      .wmt-fab-hide:focus-visible {
        opacity: 1;
        pointer-events: auto;
        transform: scale(1);
      }
      .wmt-fab-hide svg {
        width: calc(9px * var(--wmt-fab-scale, 1));
        height: calc(9px * var(--wmt-fab-scale, 1));
        min-width: 9px;
        min-height: 9px;
        pointer-events: none;
      }
      .wmt-fab-hide:hover {
        background: #ef4444;
        color: #ffffff;
        border-color: #f87171;
        transform: scale(1.18);
        box-shadow: 0 3px 8px rgba(239, 68, 68, 0.5);
      }
      .wmt-fab-hide:focus-visible {
        outline: 2px solid #38bdf8;
        outline-offset: 1px;
      }
      .wmt-fab-hide:active {
        transform: scale(0.92);
      }
      :host([data-theme="light"]) .wmt-fab-hide {
        background: #ffffff;
        color: #64748b;
        border: 1.5px solid rgba(0, 0, 0, 0.15);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
      }
      :host([data-theme="light"]) .wmt-fab-hide:hover {
        background: #ef4444;
        color: #ffffff;
        border-color: #dc2626;
        box-shadow: 0 3px 8px rgba(239, 68, 68, 0.4);
      }
      .wmt-panel {
        position: absolute;
        bottom: calc(100% + 10px);
        right: 0;
        width: 280px;
        max-width: calc(100vw - 20px);
        max-height: calc(100vh - 80px);
        overflow-y: auto;
        overscroll-behavior: contain;
        transform: scale(var(--wmt-fs-scale, 1));
        transform-origin: bottom right;
        background: var(--wmt-panel-bg);
        border-radius: 12px;
        box-shadow: var(--wmt-shadow);
        border: 1px solid var(--wmt-border);
        color: var(--wmt-text-body);
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        animation: wmtFadeIn 0.15s ease-out;
        box-sizing: border-box;
      }
      .wmt-panel.placement-below {
        bottom: auto;
        top: calc(100% + 10px);
        transform-origin: top right;
      }
      .wmt-panel.placement-align-left {
        right: auto;
        left: 0;
        transform-origin: bottom left;
      }
      .wmt-panel.placement-below.placement-align-left {
        bottom: auto;
        top: calc(100% + 10px);
        right: auto;
        left: 0;
        transform-origin: top left;
      }
      .wmt-panel::-webkit-scrollbar {
        width: 4px;
      }
      .wmt-panel::-webkit-scrollbar-track {
        background: transparent;
      }
      .wmt-panel::-webkit-scrollbar-thumb {
        background: var(--wmt-border);
        border-radius: 2px;
      }
      .wmt-panel::-webkit-scrollbar-thumb:hover {
        background: var(--wmt-text-muted);
      }
      @keyframes wmtFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      .wmt-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 1px solid var(--wmt-border);
        padding-bottom: 8px;
      }
      .wmt-title {
        font-weight: 600;
        font-size: 14px;
        color: var(--wmt-text-title);
      }
      .wmt-close {
        background: transparent;
        border: none;
        color: var(--wmt-text-muted);
        cursor: pointer;
        font-size: 16px;
        line-height: 1;
        padding: 2px 4px;
        border-radius: 4px;
      }
      .wmt-close:hover {
        color: var(--wmt-text-title);
        background: var(--wmt-surface-hover);
      }
      .wmt-close:focus-visible,
      .wmt-switch-btn:focus-visible,
      .wmt-action-btn:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
      }
      .wmt-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .wmt-status-row {
        gap: 8px;
        align-items: center;
      }
      .wmt-status-left {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .wmt-status-tag {
        font-size: 10.5px;
        font-weight: 600;
        padding: 1px 7px;
        border-radius: 9999px;
        background: var(--wmt-surface);
        color: var(--wmt-text-secondary);
        border: 1px solid var(--wmt-border);
        white-space: nowrap;
      }
      .wmt-status-tag.on {
        background: rgba(16, 185, 129, 0.15);
        color: #34d399;
        border-color: rgba(16, 185, 129, 0.3);
      }
      :host([data-theme="light"]) .wmt-status-tag.on {
        background: rgba(16, 185, 129, 0.14);
        color: #047857;
        border-color: rgba(5, 150, 105, 0.35);
      }
      .wmt-switch-btn {
        width: auto;
        padding: 3px 9px;
        border-radius: 6px;
        font-size: 11px;
        font-weight: 550;
        cursor: pointer;
        border: 1px solid var(--wmt-border);
        background: var(--wmt-surface);
        color: var(--wmt-text-secondary);
        transition: all 0.15s ease;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .wmt-switch-btn:hover {
        background: var(--wmt-surface-hover);
        color: var(--wmt-text-title);
        border-color: rgba(56, 189, 248, 0.4);
      }
      .wmt-switch-btn.active {
        background: rgba(239, 68, 68, 0.12);
        color: #f87171;
        border-color: rgba(239, 68, 68, 0.35);
      }
      .wmt-switch-btn.active:hover {
        background: rgba(239, 68, 68, 0.22);
        color: #ffffff;
      }
      :host([data-theme="light"]) .wmt-switch-btn.active {
        background: #fef2f2;
        color: #dc2626;
        border-color: rgba(220, 38, 38, 0.3);
      }
      :host([data-theme="light"]) .wmt-switch-btn.active:hover {
        background: #fee2e2;
        color: #b91c1c;
      }
      .wmt-model-row {
        gap: 8px;
        align-items: center;
      }
      .wmt-model-lbl {
        font-size: 11px;
        font-weight: 500;
        color: var(--wmt-text-secondary);
        white-space: nowrap;
        flex-shrink: 0;
      }
      .wmt-model-select {
        flex: 1;
        min-width: 0;
        padding: 4px 8px;
        border-radius: 6px;
        font-size: 11.5px;
        font-family: inherit;
        border: 1px solid var(--wmt-border);
        background: var(--wmt-surface);
        color: var(--wmt-text-title);
        outline: none;
        cursor: pointer;
        text-overflow: ellipsis;
      }
      .wmt-model-select option {
        background: var(--wmt-panel-bg);
        color: var(--wmt-text-title);
      }
      .wmt-model-select:focus-visible {
        border-color: #3b82f6;
        box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.35);
      }
      .wmt-mode-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
        background: var(--wmt-mode-bg);
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--wmt-mode-border);
      }
      .wmt-mode-label {
        font-size: 11.5px;
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        user-select: none;
      }
      .wmt-mode-label input[type="radio"] {
        accent-color: #3b82f6;
        cursor: pointer;
      }
      .wmt-mode-label input[type="radio"]:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
      }
      .wmt-actions {
        display: flex;
        gap: 8px;
      }
      .wmt-action-btn {
        flex: 1;
        height: 32px;
        padding: 0 10px;
        border-radius: 8px;
        font-size: 12px;
        font-weight: 550;
        border: none;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }
      .wmt-btn-primary {
        flex: 1.4;
        background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%);
        color: #ffffff;
        border: 1px solid rgba(255, 255, 255, 0.15);
        box-shadow: 0 2px 8px rgba(59, 130, 246, 0.3);
      }
      .wmt-btn-primary:hover:not(:disabled) {
        background: linear-gradient(135deg, #60a5fa 0%, #1d4ed8 100%);
        box-shadow: 0 3px 12px rgba(59, 130, 246, 0.45);
      }
      .wmt-btn-secondary {
        background: var(--wmt-surface);
        color: var(--wmt-text-secondary);
        border: 1px solid var(--wmt-border);
      }
      .wmt-btn-secondary:hover:not(:disabled) {
        background: var(--wmt-surface-hover);
        color: var(--wmt-text-title);
      }
      .wmt-action-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }
      .wmt-progress {
        font-size: 11px;
        color: #38bdf8;
        text-align: center;
        line-height: 1.3;
        word-break: break-word;
      }
      .wmt-progress.is-error {
        color: #f87171;
        background: rgba(239, 68, 68, 0.12);
        padding: 6px;
        border-radius: 6px;
        text-align: left;
      }
      :host([data-theme="light"]) .wmt-progress {
        color: #0284c7;
      }
      :host([data-theme="light"]) .wmt-progress.is-error {
        color: #b91c1c;
        background: #fef2f2;
        border: 1px solid rgba(220, 38, 38, 0.25);
      }
      .wmt-hint {
        font-size: 11px;
        color: var(--wmt-text-muted);
        text-align: center;
        line-height: 1.3;
      }
      .wmt-warning {
        font-size: 11px;
        color: #f87171;
        background: rgba(239, 68, 68, 0.12);
        padding: 6px;
        border-radius: 4px;
        line-height: 1.3;
      }
      :host([data-theme="light"]) .wmt-warning {
        color: #b91c1c;
        background: #fef2f2;
        border: 1px solid rgba(220, 38, 38, 0.25);
      }
      @media (prefers-reduced-motion: reduce) {
        .wmt-btn.state-idle .wmt-mascot-img,
        .wmt-btn.busy .wmt-mascot-img,
        .wmt-btn.state-thinking .wmt-mascot-img,
        .wmt-btn.state-done .wmt-mascot-img,
        .wmt-halo-orbit,
        .wmt-mascot-zzz span,
        .wmt-badge.busy,
        .wmt-btn.busy svg,
        .wmt-panel {
          animation: none !important;
          transition: none !important;
        }
        .wmt-btn.has-mascot.state-idle .wmt-mascot-zzz {
          display: none;
        }
      }
    `;

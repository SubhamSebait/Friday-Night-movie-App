// movie-watch.js
// Injects "Watch Now" button + episode picker (TV) + ad-warning modal.
// Drop-in — zero changes to movie.js needed.
// Scrapes season/episode data from the DOM that movie.js already rendered.

(function () {
  "use strict";

  injectStyles();

  let injected = false;
  let observer, poll;

  function tryInject() {
    if (injected) return;
    const actions = document.querySelector(".detail-actions");
    if (!actions) return;
    if (document.getElementById("watchNowBtn")) { injected = true; return; }
    injected = true;
    if (observer) observer.disconnect();
    clearInterval(poll);
    injectButton(actions);
  }

  function init() {
    observer = new MutationObserver(tryInject);
    observer.observe(document.body, { childList: true, subtree: true });
    poll = setInterval(() => { tryInject(); if (injected) clearInterval(poll); }, 200);
    setTimeout(() => clearInterval(poll), 15000);
  }

  if (document.body) init();
  else document.addEventListener("DOMContentLoaded", init);

  // ── Button ─────────────────────────────────────────────────────────────────
  function injectButton(actions) {
    const btn = document.createElement("button");
    btn.id        = "watchNowBtn";
    btn.innerHTML = ICON_PLAY + '<span class="watch-btn-label">Watch Now</span>';
    btn.addEventListener("click", handleWatch);
    actions.insertBefore(btn, actions.firstChild);
    buildWarningModal();
  }

  // ── Click: branch on movie vs TV ───────────────────────────────────────────
  function handleWatch() {
    if (detectType() === "tv") {
      showPickerModal();
    } else {
      const id  = getImdbId();
      if (!id) return;
      showWarningModal(`https://vidsrc.icu/embed/movie/${id}`);
    }
  }

  // ── Scrape season/episode data from movie.js's rendered DOM ───────────────
  function getSeasons() {
    // movie.js renders: <button class="season-tab" onclick="switchSeason('1',this)">Season 1 ...</button>
    // and: <div class="season-panel" data-season="1"> containing .ep-card elements
    const panels = document.querySelectorAll(".season-panel[data-season]");
    const seasons = [];
    panels.forEach(panel => {
      const num = panel.dataset.season;
      const eps = [];
      panel.querySelectorAll(".ep-card").forEach(card => {
        const numEl   = card.querySelector(".ep-num");
        const titleEl = card.querySelector(".ep-title");
        const durEl   = card.querySelector(".ep-dur");
        const ratEl   = card.querySelector(".ep-rating");
        const epNum   = numEl   ? numEl.textContent.replace(/^E/, "").trim() : null;
        const epTitle = titleEl ? titleEl.textContent.trim() : `Episode ${epNum}`;
        const epDur   = durEl   ? durEl.textContent.trim()  : "";
        const epRat   = ratEl   ? ratEl.textContent.replace(/[^0-9.]/g,"").trim() : "";
        if (epNum) eps.push({ num: epNum, title: epTitle, dur: epDur, rating: epRat });
      });
      if (eps.length) seasons.push({ num, eps });
    });
    return seasons;
  }

  // ── Episode Picker Modal ───────────────────────────────────────────────────
  function showPickerModal() {
    let existing = document.getElementById("watchPickerOverlay");
    if (existing) { existing.classList.add("wm-visible"); return; }

    const seasons = getSeasons();
    const id      = getImdbId();
    if (!seasons.length || !id) {
      // No episode data yet — fall back to S1E1
      showWarningModal(`https://vidsrc.icu/embed/tv/${id}/1/1`);
      return;
    }

    const overlay = document.createElement("div");
    overlay.id = "watchPickerOverlay";

    overlay.innerHTML = `
      <div id="watchPickerModal">
        <div class="wpm-header">
          <div class="wpm-title-row">
            <div class="wpm-icon">${ICON_TV}</div>
            <h2>Select episode</h2>
          </div>
          <button class="wpm-close" id="pickerClose" aria-label="Close">✕</button>
        </div>

        <div class="wpm-season-tabs" id="pickerSeasonTabs">
          ${seasons.map((s, i) => `
            <button class="wpm-season-btn ${i === 0 ? "active" : ""}"
                    data-season="${s.num}">
              Season ${s.num}
              <span class="wpm-ep-count">${s.eps.length} ep</span>
            </button>`).join("")}
        </div>

        <div class="wpm-episode-list" id="pickerEpisodeList">
          ${buildEpList(seasons[0], id)}
        </div>

        <p class="wpm-note">
          ${ICON_SHIELD} Uses a third-party player — ad blocker recommended
        </p>
      </div>
    `;

    document.body.appendChild(overlay);

    // Season tab switching
    overlay.querySelectorAll(".wpm-season-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        overlay.querySelectorAll(".wpm-season-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        const sNum = btn.dataset.season;
        const season = seasons.find(s => s.num === sNum);
        document.getElementById("pickerEpisodeList").innerHTML = buildEpList(season, id);
        attachEpListeners(overlay, id);
      });
    });

    attachEpListeners(overlay, id);

    document.getElementById("pickerClose").addEventListener("click", closePickerModal);
    overlay.addEventListener("click", e => { if (e.target === overlay) closePickerModal(); });
    document.addEventListener("keydown", pickerKeyHandler);

    requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add("wm-visible")));
  }

  function buildEpList(season, id) {
    if (!season) return "";
    return season.eps.map(ep => `
      <button class="wpm-ep-row" data-season="${season.num}" data-ep="${ep.num}">
        <span class="wpm-ep-badge">E${ep.num}</span>
        <span class="wpm-ep-title">${ep.title}</span>
        <span class="wpm-ep-meta">
          ${ep.dur    ? `<span class="wpm-ep-dur">${ep.dur}</span>` : ""}
          ${ep.rating ? `<span class="wpm-ep-rat">⭐ ${ep.rating}</span>` : ""}
        </span>
        <span class="wpm-ep-play">${ICON_PLAY_SMALL}</span>
      </button>`).join("");
  }

  function attachEpListeners(overlay, id) {
    overlay.querySelectorAll(".wpm-ep-row").forEach(row => {
      row.addEventListener("click", () => {
        const s = row.dataset.season;
        const e = row.dataset.ep;
        closePickerModal();
        showWarningModal(`https://vidsrc.icu/embed/tv/${id}/${s}/${e}`);
      });
    });
  }

  function closePickerModal() {
    const overlay = document.getElementById("watchPickerOverlay");
    if (!overlay) return;
    overlay.classList.remove("wm-visible");
    document.removeEventListener("keydown", pickerKeyHandler);
  }

  function pickerKeyHandler(e) {
    if (e.key === "Escape") closePickerModal();
  }

  // ── Ad Warning Modal ───────────────────────────────────────────────────────
  function buildWarningModal() {
    if (document.getElementById("watchWarnOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "watchWarnOverlay";
    overlay.innerHTML = `
      <div id="watchWarnModal" role="dialog" aria-modal="true" aria-labelledby="warnTitle">

        <div class="wm-icon-wrap">
          <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 2L2 19h20L12 2z" stroke="#e50914" stroke-width="1.6"
              stroke-linejoin="round" fill="rgba(229,9,20,0.08)"/>
            <path d="M12 9v5" stroke="#e50914" stroke-width="1.8" stroke-linecap="round"/>
            <circle cx="12" cy="17" r="0.8" fill="#e50914"/>
          </svg>
        </div>

        <h2 id="warnTitle">Before you watch</h2>

        <p class="wm-body">
          This player is hosted on a third-party site that may contain
          <strong>intrusive or harmful ads</strong>.
          For a safe experience, please use one of the following:
        </p>

        <ul class="wm-tips">
          <li>
            <span class="wm-tip-icon">🦁</span>
            <div>
              <strong>Brave Browser</strong>
              <span>Built-in ad &amp; tracker blocking</span>
            </div>
          </li>
          <li>
            <span class="wm-tip-icon">🛡️</span>
            <div>
              <strong>uBlock Origin</strong>
              <span>Free extension for Chrome / Firefox / Edge</span>
            </div>
          </li>
          <li>
            <span class="wm-tip-icon">🔒</span>
            <div>
              <strong>Any ad blocker</strong>
              <span>Helps block pop-ups and redirect ads</span>
            </div>
          </li>
        </ul>

        <div class="wm-actions">
          <button id="warnReturn" class="wm-btn-return">← Return</button>
          <button id="warnGo"     class="wm-btn-go">
            ${ICON_PLAY_SMALL} Watch Anyway
          </button>
        </div>

        <p class="wm-disclaimer">
          F Nights does not host any content. All streams are from third-party services.
        </p>

      </div>
    `;
    document.body.appendChild(overlay);
    document.getElementById("warnReturn").addEventListener("click", closeWarningModal);
    document.getElementById("warnGo").addEventListener("click", () => {
      const url = overlay.dataset.url;
      closeWarningModal();
      window.open(url, "_blank", "noopener,noreferrer");
    });
    overlay.addEventListener("click", e => { if (e.target === overlay) closeWarningModal(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") closeWarningModal(); });
  }

  function showWarningModal(url) {
    const overlay = document.getElementById("watchWarnOverlay");
    if (!overlay) { buildWarningModal(); showWarningModal(url); return; }
    overlay.dataset.url = url;
    overlay.classList.add("wm-visible");
    document.body.style.overflow = "hidden";
  }

  function closeWarningModal() {
    const overlay = document.getElementById("watchWarnOverlay");
    if (!overlay) return;
    overlay.classList.remove("wm-visible");
    document.body.style.overflow = "";
  }

  // ── Helpers ────────────────────────────────────────────────────────────────
  function detectType() {
    const badge = document.querySelector(".detail-type-badge:not(.unreleased-badge)");
    if (!badge) return "movie";
    const t = badge.textContent.toLowerCase();
    if (t.includes("tv") || t.includes("series") || t.includes("episode")) return "tv";
    return "movie";
  }

  function getImdbId() {
    return new URLSearchParams(window.location.search).get("id");
  }

  // ── Icons ──────────────────────────────────────────────────────────────────
  const ICON_PLAY = `<svg class="watch-btn-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="1.3"/>
    <path d="M6.5 5.5l4 2.5-4 2.5V5.5z" fill="currentColor"/>
  </svg>`;

  const ICON_PLAY_SMALL = `<svg style="width:13px;height:13px;vertical-align:middle;margin-right:5px;flex-shrink:0" viewBox="0 0 16 16" fill="none">
    <circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="1.3"/>
    <path d="M6.5 5.5l4 2.5-4 2.5V5.5z" fill="currentColor"/>
  </svg>`;

  const ICON_TV = `<svg style="width:20px;height:20px;flex-shrink:0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <rect x="2" y="4" width="20" height="14" rx="2"/>
    <path d="M8 20h8M12 18v2"/>
  </svg>`;

  const ICON_SHIELD = `<svg style="width:12px;height:12px;display:inline;vertical-align:middle;margin-right:4px;opacity:0.6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 2L4 6v6c0 5 3.5 9.7 8 11 4.5-1.3 8-6 8-11V6L12 2z"/>
  </svg>`;

  // ── Styles ─────────────────────────────────────────────────────────────────
  function injectStyles() {
    if (document.getElementById("watch-now-styles")) return;
    const s = document.createElement("style");
    s.id = "watch-now-styles";
    s.textContent = `

      /* ── Watch Now Button ── */
      #watchNowBtn {
        display: inline-flex; align-items: center; gap: 8px;
        padding: 11px 22px;
        background: #e50914;
        border: 1px solid rgba(229,9,20,0.6);
        border-radius: 10px; color: #fff;
        font-family: "DM Sans", sans-serif; font-size: 14px; font-weight: 600;
        cursor: pointer; transition: all 0.2s; letter-spacing: 0.2px;
      }
      #watchNowBtn:hover {
        background: #c8000f; transform: translateY(-1px);
        box-shadow: 0 6px 24px rgba(229,9,20,0.4);
      }
      #watchNowBtn:active { transform: translateY(0); }
      .watch-btn-icon { width: 16px; height: 16px; flex-shrink: 0; transition: transform 0.2s; }
      #watchNowBtn:hover .watch-btn-icon { transform: scale(1.15); }

      /* ── Shared overlay base ── */
      #watchPickerOverlay,
      #watchWarnOverlay {
        position: fixed; inset: 0;
        background: rgba(0,0,0,0.78);
        backdrop-filter: blur(6px);
        z-index: 99999;
        display: flex; align-items: center; justify-content: center;
        padding: 20px;
        opacity: 0; pointer-events: none;
        transition: opacity 0.25s;
      }
      #watchPickerOverlay.wm-visible,
      #watchWarnOverlay.wm-visible { opacity: 1; pointer-events: all; }

      /* ── Picker Modal ── */
      #watchPickerModal {
        background: #141414;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 18px;
        width: 100%; max-width: 520px;
        max-height: 82vh;
        display: flex; flex-direction: column;
        box-shadow: 0 24px 80px rgba(0,0,0,0.7);
        transform: translateY(14px) scale(0.97);
        transition: transform 0.25s;
        overflow: hidden;
      }
      #watchPickerOverlay.wm-visible #watchPickerModal {
        transform: translateY(0) scale(1);
      }

      .wpm-header {
        display: flex; align-items: center; justify-content: space-between;
        padding: 22px 24px 16px;
        border-bottom: 1px solid rgba(255,255,255,0.07);
        flex-shrink: 0;
      }
      .wpm-title-row {
        display: flex; align-items: center; gap: 10px; color: #fff;
      }
      .wpm-title-row h2 {
        margin: 0; font-family: "DM Sans", sans-serif;
        font-size: 17px; font-weight: 600; color: #fff;
      }
      .wpm-icon { color: #e50914; display: flex; }
      .wpm-close {
        background: none; border: none; color: #555; font-size: 16px;
        cursor: pointer; padding: 4px 8px; border-radius: 6px;
        transition: color 0.2s, background 0.2s; line-height: 1;
      }
      .wpm-close:hover { color: #ccc; background: rgba(255,255,255,0.06); }

      /* Season tabs */
      .wpm-season-tabs {
        display: flex; gap: 6px; padding: 14px 24px 10px;
        overflow-x: auto; flex-shrink: 0;
        scrollbar-width: none;
      }
      .wpm-season-tabs::-webkit-scrollbar { display: none; }
      .wpm-season-btn {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 7px 14px;
        background: rgba(255,255,255,0.05);
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 8px; color: #888;
        font-family: "DM Sans", sans-serif; font-size: 13px; font-weight: 500;
        cursor: pointer; white-space: nowrap; transition: all 0.18s; flex-shrink: 0;
      }
      .wpm-season-btn:hover { background: rgba(255,255,255,0.09); color: #ccc; }
      .wpm-season-btn.active {
        background: rgba(229,9,20,0.12);
        border-color: rgba(229,9,20,0.4); color: #e50914;
      }
      .wpm-ep-count {
        font-size: 11px; color: #555;
        background: rgba(255,255,255,0.06);
        border-radius: 4px; padding: 1px 5px;
      }
      .wpm-season-btn.active .wpm-ep-count { color: rgba(229,9,20,0.6); background: rgba(229,9,20,0.08); }

      /* Episode list */
      .wpm-episode-list {
        overflow-y: auto; flex: 1;
        padding: 6px 14px 10px;
        scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.1) transparent;
      }
      .wpm-episode-list::-webkit-scrollbar { width: 4px; }
      .wpm-episode-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 4px; }

      .wpm-ep-row {
        display: flex; align-items: center; gap: 10px; width: 100%;
        padding: 10px 12px;
        background: none; border: none; border-radius: 8px;
        color: #bbb; cursor: pointer; text-align: left;
        transition: background 0.15s, color 0.15s;
        font-family: "DM Sans", sans-serif;
      }
      .wpm-ep-row:hover {
        background: rgba(255,255,255,0.05); color: #fff;
      }
      .wpm-ep-row:hover .wpm-ep-play { opacity: 1; color: #e50914; }

      .wpm-ep-badge {
        font-size: 11px; font-weight: 600; color: #e50914;
        background: rgba(229,9,20,0.1); border: 1px solid rgba(229,9,20,0.2);
        border-radius: 5px; padding: 2px 7px; flex-shrink: 0; min-width: 32px;
        text-align: center;
      }
      .wpm-ep-title {
        flex: 1; font-size: 13px; font-weight: 500;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .wpm-ep-meta {
        display: flex; align-items: center; gap: 8px; flex-shrink: 0;
      }
      .wpm-ep-dur  { font-size: 11px; color: #555; }
      .wpm-ep-rat  { font-size: 11px; color: #f5c518; }
      .wpm-ep-play {
        opacity: 0; transition: opacity 0.15s; flex-shrink: 0;
        display: flex; align-items: center;
      }

      .wpm-note {
        flex-shrink: 0;
        margin: 0; padding: 12px 24px 14px;
        border-top: 1px solid rgba(255,255,255,0.06);
        font-family: "DM Sans", sans-serif; font-size: 11px;
        color: #444; text-align: center;
      }

      /* ── Warning Modal ── */
      #watchWarnModal {
        background: #141414;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 18px; padding: 36px 32px 28px;
        max-width: 440px; width: 100%;
        box-shadow: 0 24px 80px rgba(0,0,0,0.7);
        transform: translateY(12px) scale(0.97);
        transition: transform 0.25s; text-align: center;
      }
      #watchWarnOverlay.wm-visible #watchWarnModal { transform: translateY(0) scale(1); }

      .wm-icon-wrap { display:flex; justify-content:center; margin-bottom:18px; }
      .wm-icon-wrap svg { width:48px; height:48px; }

      #watchWarnModal h2 {
        font-family:"DM Sans",sans-serif; font-size:20px; font-weight:600;
        color:#fff; margin:0 0 12px;
      }
      .wm-body {
        font-family:"DM Sans",sans-serif; font-size:13.5px; color:#999;
        line-height:1.6; margin:0 0 20px;
      }
      .wm-body strong { color:#ef9a9a; }

      .wm-tips {
        list-style:none; margin:0 0 24px; padding:0; text-align:left;
        display:flex; flex-direction:column; gap:10px;
      }
      .wm-tips li {
        display:flex; align-items:center; gap:12px;
        background:rgba(255,255,255,0.04);
        border:1px solid rgba(255,255,255,0.07);
        border-radius:10px; padding:11px 14px;
      }
      .wm-tip-icon { font-size:20px; flex-shrink:0; }
      .wm-tips li div { display:flex; flex-direction:column; gap:2px; }
      .wm-tips li strong {
        font-family:"DM Sans",sans-serif; font-size:13px;
        font-weight:600; color:#e0e0e0;
      }
      .wm-tips li span {
        font-family:"DM Sans",sans-serif; font-size:12px; color:#666;
      }

      .wm-actions {
        display:flex; gap:10px; justify-content:center; margin-bottom:18px;
      }
      .wm-btn-return {
        flex:1; padding:11px 16px;
        background:rgba(255,255,255,0.05);
        border:1px solid rgba(255,255,255,0.1);
        border-radius:10px; color:#888;
        font-family:"DM Sans",sans-serif; font-size:13px; font-weight:500;
        cursor:pointer; transition:all 0.2s;
      }
      .wm-btn-return:hover {
        background:rgba(255,255,255,0.09); color:#ccc;
        border-color:rgba(255,255,255,0.18);
      }
      .wm-btn-go {
        flex:1; padding:11px 16px;
        background:#e50914; border:none; border-radius:10px; color:#fff;
        font-family:"DM Sans",sans-serif; font-size:13px; font-weight:600;
        cursor:pointer; transition:all 0.2s;
        display:inline-flex; align-items:center; justify-content:center;
      }
      .wm-btn-go:hover { background:#c8000f; box-shadow:0 4px 16px rgba(229,9,20,0.4); }

      .wm-disclaimer {
        font-family:"DM Sans",sans-serif; font-size:11px;
        color:#444; margin:0; line-height:1.5;
      }
    `;
    document.head.appendChild(s);
  }

})();
// movie-wl.js
// Drop-in watchlist integration for movie.html — zero changes to movie.js.
// Requires: auth.js loaded before this file.

(function () {
  "use strict";

  injectStyles();

  let injected = false;
  let observer;
  let poll;

  function tryInject() {
    if (injected) return;
    const actions = document.querySelector(".detail-actions");
    if (!actions) return;
    if (document.getElementById("wlDetailBtn")) { injected = true; return; }
    injected = true;
    if (observer) observer.disconnect();
    clearInterval(poll);
    injectButton(actions);
  }

  function init() {
    observer = new MutationObserver(tryInject);
    observer.observe(document.body, { childList: true, subtree: true });

    poll = setInterval(() => {
      tryInject();
      if (injected) clearInterval(poll);
    }, 200);
    setTimeout(() => clearInterval(poll), 15000);
  }

  if (document.body) {
    init();
  } else {
    document.addEventListener("DOMContentLoaded", init);
  }

  function injectButton(actions) {
    const btn = document.createElement("button");
    btn.id        = "wlDetailBtn";
    btn.innerHTML = ICON_BOOKMARK + '<span class="wl-detail-label">Save to Watchlist</span>';
    btn.addEventListener("click", handleToggle);
    actions.insertBefore(btn, actions.firstChild);

    const id = getImdbId();
    if (id && Auth.isLoggedIn()) {
      WatchlistAPI.check(id).then(({ inWatchlist }) => {
        if (inWatchlist) setActive(btn, true);
      }).catch(() => {});
    }
  }

  async function handleToggle() {
    const btn = document.getElementById("wlDetailBtn");
    const id  = getImdbId();
    if (!id || !btn) return;

    if (!Auth.isLoggedIn()) {
      sessionStorage.setItem("fn_return", window.location.href);
      showToast("Sign in to save titles", "info");
      setTimeout(() => { window.location.href = "login.html"; }, 1200);
      return;
    }

    btn.disabled = true;
    const isActive = btn.dataset.active === "true";

    if (isActive) {
      try {
        await WatchlistAPI.remove(id);
        setActive(btn, false);
        showToast("Removed from watchlist", "info");
      } catch (err) {
        showToast(err.message, "error");
      }
    } else {
      try {
        await WatchlistAPI.add(scrapeDetailData(id));
        setActive(btn, true);
        showToast("Saved to watchlist", "success");
      } catch (err) {
        if (err.message.includes("Already")) setActive(btn, true);
        else showToast(err.message, "error");
      }
    }
    btn.disabled = false;
  }

  function scrapeDetailData(id) {
    const titleEl   = document.querySelector(".detail-title");
    const posterEl  = document.querySelector(".detail-poster-img");
    const pills     = document.querySelectorAll(".dpill.genre-pill");
    const ratingEl  = document.querySelector(".rating-donut text");
    const yearPill  = document.querySelector(".dpill");
    const typeEl    = document.querySelector(".detail-type-badge:not(.unreleased-badge)");

    const title     = titleEl?.textContent.trim()  || "Unknown";
    const posterUrl = posterEl?.src                || "";
    const genres    = [...pills].map(p => p.textContent.trim()).filter(Boolean);
    const rating    = parseFloat(ratingEl?.textContent) || 0;
    const year      = (yearPill?.textContent || "").replace(/[^0-9]/g, "").slice(0, 4);
    const type      = (typeEl?.textContent || "").replace(/\s+/g, "").toLowerCase();

    return { id, primaryTitle: title, primaryImage: { url: posterUrl },
             genres, rating: { aggregateRating: rating }, startYear: year, type };
  }

  function getImdbId() {
    return new URLSearchParams(window.location.search).get("id");
  }

  function setActive(btn, active) {
    btn.dataset.active = active ? "true" : "false";
    btn.innerHTML = (active ? ICON_CHECK : ICON_BOOKMARK)
      + '<span class="wl-detail-label">' + (active ? "Saved" : "Save to Watchlist") + '</span>';
    btn.onclick = handleToggle;
  }

  const ICON_BOOKMARK = '<svg class="wl-detail-icon" viewBox="0 0 16 18" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M2 2.5C2 1.67 2.67 1 3.5 1h9C13.33 1 14 1.67 14 2.5V16l-6-3-6 3V2.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  const ICON_CHECK    = '<svg class="wl-detail-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 8l4 4 6-7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function showToast(msg, type = "info") {
    document.querySelectorAll(".fn-toast").forEach(t => t.remove());
    const toast = document.createElement("div");
    toast.className = `fn-toast fn-toast-${type}`;
    toast.textContent = msg;
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => toast.classList.add("fn-toast-in"));
    });
    setTimeout(() => {
      toast.classList.remove("fn-toast-in");
      setTimeout(() => toast.remove(), 350);
    }, 2800);
  }

  function injectStyles() {
    if (document.getElementById("wl-detail-styles")) return;
    const style = document.createElement("style");
    style.id = "wl-detail-styles";
    style.textContent = `
      #wlDetailBtn {
        display: inline-flex; align-items: center; gap: 8px;
        padding: 11px 20px;
        background: rgba(255,255,255,0.06);
        border: 1px solid rgba(255,255,255,0.12);
        border-radius: 10px; color: #ccc;
        font-family: "DM Sans", sans-serif; font-size: 14px; font-weight: 500;
        cursor: pointer; transition: all 0.2s;
      }
      #wlDetailBtn:hover {
        background: rgba(229,9,20,0.12); border-color: rgba(229,9,20,0.4);
        color: #fff; transform: translateY(-1px);
        box-shadow: 0 6px 20px rgba(229,9,20,0.15);
      }
      #wlDetailBtn[data-active="true"] {
        background: rgba(76,175,80,0.1); border-color: rgba(76,175,80,0.4); color: #81c784;
      }
      #wlDetailBtn[data-active="true"]:hover {
        background: rgba(229,9,20,0.1); border-color: rgba(229,9,20,0.4); color: #ef9a9a;
      }
      #wlDetailBtn:disabled { opacity: 0.5; cursor: not-allowed; transform: none !important; }
      .wl-detail-icon { width: 16px; height: 16px; flex-shrink: 0; transition: transform 0.2s; }
      #wlDetailBtn:hover .wl-detail-icon { transform: scale(1.15); }
      .fn-toast {
        position: fixed; bottom: 28px; left: 50%;
        transform: translateX(-50%) translateY(12px);
        background: #1a1a1a; border: 1px solid rgba(255,255,255,0.1);
        border-radius: 10px; color: #ccc; font-family: "DM Sans", sans-serif;
        font-size: 13px; padding: 10px 20px; z-index: 9999; opacity: 0;
        transition: opacity 0.3s, transform 0.3s; pointer-events: none;
        white-space: nowrap; box-shadow: 0 8px 32px rgba(0,0,0,0.5);
      }
      .fn-toast.fn-toast-in      { opacity: 1; transform: translateX(-50%) translateY(0); }
      .fn-toast.fn-toast-success { border-color: rgba(76,175,80,0.3);   color: #81c784; }
      .fn-toast.fn-toast-error   { border-color: rgba(229,9,20,0.3);    color: #ef9a9a; }
      .fn-toast.fn-toast-info    { border-color: rgba(100,181,246,0.3); color: #90caf9; }
      .nav-auth { display:flex; align-items:center; gap:10px; margin-left:auto; }
      .nav-wl-link { color:#888; text-decoration:none; font-family:"DM Sans",sans-serif; font-size:13px; transition:color 0.2s; }
      .nav-wl-link:hover { color:#fff; }
      .nav-avatar { width:32px; height:32px; border-radius:50%; background:rgba(229,9,20,0.15); border:1px solid rgba(229,9,20,0.35); display:flex; align-items:center; justify-content:center; font-family:"DM Sans",sans-serif; font-size:12px; font-weight:600; color:#e50914; }
      .nav-logout-btn { background:none; border:1px solid rgba(255,255,255,0.08); border-radius:7px; color:#555; font-family:"DM Sans",sans-serif; font-size:12px; padding:6px 12px; cursor:pointer; transition:all 0.2s; }
      .nav-logout-btn:hover { border-color:rgba(229,9,20,0.4); color:#ccc; }
      .nav-login-btn { background:rgba(229,9,20,0.1); border:1px solid rgba(229,9,20,0.3); border-radius:7px; color:#e50914; font-family:"DM Sans",sans-serif; font-size:13px; font-weight:500; padding:7px 16px; text-decoration:none; transition:all 0.2s; }
      .nav-login-btn:hover { background:rgba(229,9,20,0.2); }
    `;
    document.head.appendChild(style);
  }

})();
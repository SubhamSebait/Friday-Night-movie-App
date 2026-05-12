// watchlist-integration.js
// Drop-in integration for F Nights — zero changes to script.js needed.
// Uses MutationObserver to inject watchlist buttons as cards are rendered.
// Requires: auth.js loaded before this file.

(function () {
  "use strict";

  // Inject Watchlist tab into existing nav
  document.addEventListener("DOMContentLoaded", () => {
    const tabs = document.querySelector(".nav-tabs");
    if (tabs && !tabs.querySelector('a[href="watchlist.html"]')) {
      const wlTab = document.createElement("a");
      wlTab.href      = "watchlist.html";
      wlTab.className = "tab";
      wlTab.textContent = "Watchlist";
      tabs.appendChild(wlTab);
    }

    // Inject button styles
    injectStyles();

    // Watch #movieContainer (index + search pages both use this id)
    const container = document.getElementById("movieContainer");
    if (container) startObserving(container);

    // Also observe body for dynamically added .movie-cards (covers search page)
    const bodyObserver = new MutationObserver(() => {
      document.querySelectorAll(".movie-card:not([data-wl-injected])").forEach(card => {
        card.setAttribute("data-wl-injected", "1");
        injectButtonIntoCard(card);
      });
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });
  });

  function injectStyles() {
    if (document.getElementById("wl-btn-styles")) return;
    const style = document.createElement("style");
    style.id = "wl-btn-styles";
    style.textContent = `
      /* ── Watchlist Card Button ── */
      .card-wl-btn {
        position: absolute;
        bottom: 10px;
        right: 10px;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        background: rgba(10, 10, 10, 0.82);
        backdrop-filter: blur(8px);
        border: 1px solid rgba(255,255,255,0.12);
        border-radius: 8px;
        color: #bbb;
        font-family: "DM Sans", sans-serif;
        font-size: 12px;
        font-weight: 500;
        letter-spacing: 0.3px;
        cursor: pointer;
        opacity: 0;
        transform: translateY(4px);
        transition: opacity 0.2s, transform 0.2s, background 0.2s, border-color 0.2s, color 0.2s;
        z-index: 10;
        white-space: nowrap;
      }

      .card-wl-btn .wl-btn-icon {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        transition: transform 0.2s;
      }

      .movie-card:hover .card-wl-btn {
        opacity: 1;
        transform: translateY(0);
      }

      .card-wl-btn:hover {
        background: rgba(229,9,20,0.85);
        border-color: rgba(229,9,20,0.6);
        color: #fff;
      }

      .card-wl-btn:hover .wl-btn-icon { transform: scale(1.15); }

      .card-wl-btn[data-active="true"] {
        opacity: 1;
        transform: translateY(0);
        background: rgba(76,175,80,0.2);
        border-color: rgba(76,175,80,0.5);
        color: #81c784;
      }

      .card-wl-btn[data-active="true"]:hover {
        background: rgba(229,9,20,0.5);
        border-color: rgba(229,9,20,0.5);
        color: #fff;
      }

      .card-wl-btn[data-active="true"] .wl-btn-label::before { content: "Saved"; }
      .card-wl-btn:not([data-active="true"]) .wl-btn-label::before { content: "Save"; }
      .card-wl-btn[data-active="true"]:hover .wl-btn-label::before { content: "Remove"; }

      .card-wl-btn:disabled { opacity: 0.5; cursor: not-allowed; }

      /* ── Toast ── */
      .fn-toast {
        position: fixed;
        bottom: 28px;
        left: 50%;
        transform: translateX(-50%) translateY(12px);
        background: #1a1a1a;
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 10px;
        color: #ccc;
        font-family: "DM Sans", sans-serif;
        font-size: 13px;
        padding: 10px 20px;
        z-index: 9999;
        opacity: 0;
        transition: opacity 0.3s, transform 0.3s;
        pointer-events: none;
        white-space: nowrap;
        box-shadow: 0 8px 32px rgba(0,0,0,0.5);
      }
      .fn-toast.fn-toast-in { opacity: 1; transform: translateX(-50%) translateY(0); }
      .fn-toast.fn-toast-success { border-color: rgba(76,175,80,0.3); color: #81c784; }
      .fn-toast.fn-toast-error   { border-color: rgba(229,9,20,0.3);  color: #ef9a9a; }
      .fn-toast.fn-toast-info    { border-color: rgba(100,181,246,0.3); color: #90caf9; }

      /* ── Nav Auth ── */
      .nav-auth {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-left: auto;
      }
      .nav-wl-link {
        color: #888;
        text-decoration: none;
        font-family: "DM Sans", sans-serif;
        font-size: 13px;
        transition: color 0.2s;
      }
      .nav-wl-link:hover { color: #fff; }
      .nav-avatar {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        background: rgba(229,9,20,0.2);
        border: 1px solid rgba(229,9,20,0.4);
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: "DM Sans", sans-serif;
        font-size: 12px;
        font-weight: 600;
        color: #e50914;
        cursor: default;
      }
      .nav-logout-btn {
        background: none;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 7px;
        color: #555;
        font-family: "DM Sans", sans-serif;
        font-size: 12px;
        padding: 6px 12px;
        cursor: pointer;
        transition: all 0.2s;
      }
      .nav-logout-btn:hover { border-color: rgba(229,9,20,0.4); color: #ccc; }
      .nav-login-btn {
        background: rgba(229,9,20,0.1);
        border: 1px solid rgba(229,9,20,0.3);
        border-radius: 7px;
        color: #e50914;
        font-family: "DM Sans", sans-serif;
        font-size: 13px;
        font-weight: 500;
        padding: 7px 16px;
        text-decoration: none;
        transition: all 0.2s;
      }
      .nav-login-btn:hover { background: rgba(229,9,20,0.2); }
    `;
    document.head.appendChild(style);
  }

  // ── Bookmark SVG icon ─────────────────────────────────────────────────────
  const ICON_BOOKMARK = `<svg class="wl-btn-icon" viewBox="0 0 16 18" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M2 2.5C2 1.67 2.67 1 3.5 1h9C13.33 1 14 1.67 14 2.5V16l-6-3-6 3V2.5z"
      stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
  </svg>`;

  const ICON_CHECK = `<svg class="wl-btn-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M3 8l4 4 6-7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

  // ── MutationObserver ───────────────────────────────────────────────────────
  function startObserving(container) {
    injectButtons(container.querySelectorAll(".movie-card"));
    const observer = new MutationObserver((mutations) => {
      for (const mut of mutations) {
        for (const node of mut.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.classList.contains("movie-card")) {
            injectButtonIntoCard(node);
          } else {
            const cards = node.querySelectorAll ? node.querySelectorAll(".movie-card") : [];
            injectButtons(cards);
          }
        }
      }
    });
    observer.observe(container, { childList: true, subtree: true });
  }

  function injectButtons(cards) { cards.forEach(injectButtonIntoCard); }

  function injectButtonIntoCard(card) {
    const id = card.dataset.id;
    if (!id || card.querySelector(".card-wl-btn")) return;

    const btn = document.createElement("button");
    btn.className = "card-wl-btn";
    btn.id        = `wlBtn-${id}`;
    btn.title     = "Save to Watchlist";
    btn.innerHTML = `${ICON_BOOKMARK}<span class="wl-btn-label"></span>`;

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      handleCardToggle(id, card, btn);
    });

    const poster = card.querySelector(".card-poster");
    if (poster) poster.appendChild(btn);

    if (Auth.isLoggedIn()) {
      WatchlistAPI.check(id).then(({ inWatchlist }) => {
        if (inWatchlist) setCardActive(btn, true);
      }).catch(() => {});
    }
  }

  async function handleCardToggle(id, card, btn) {
    if (!Auth.isLoggedIn()) {
      sessionStorage.setItem("fn_return", window.location.href);
      showToast("Sign in to save titles", "info");
      setTimeout(() => { window.location.href = "login.html"; }, 1200);
      return;
    }

    const isActive = btn.dataset.active === "true";
    btn.disabled = true;

    if (isActive) {
      try {
        await WatchlistAPI.remove(id);
        setCardActive(btn, false);
        showToast("Removed from watchlist", "info");
      } catch (err) {
        showToast(err.message, "error");
      }
    } else {
      const movie = scrapeCardData(id, card);
      try {
        await WatchlistAPI.add(movie);
        setCardActive(btn, true);
        showToast(`Saved to watchlist`, "success");
      } catch (err) {
        if (err.message.includes("Already")) setCardActive(btn, true);
        else showToast(err.message, "error");
      }
    }

    btn.disabled = false;
  }

  function scrapeCardData(id, card) {
    const titleEl  = card.querySelector(".card-title");
    const ratingEl = card.querySelector(".card-rating");
    const genreEl  = card.querySelector(".genres");
    const yearEl   = card.querySelector(".release-date");
    const badgeEl  = card.querySelector(".card-badge");
    const imgEl    = card.querySelector("img");

    const title  = titleEl?.textContent.trim() || "Unknown";
    const imgSrc = imgEl?.src || "";
    const type   = badgeEl?.textContent.trim() || "";
    const year   = (yearEl?.textContent || "").replace("📅", "").trim().split(",").pop()?.trim() || "";
    const ratingText = (ratingEl?.textContent || "").replace(/[^\d.]/g, "");
    const rating = parseFloat(ratingText) || 0;
    const genres = (genreEl?.textContent || "").split("·").map(g => g.trim()).filter(Boolean);

    return {
      id,
      primaryTitle: title,
      primaryImage: { url: imgSrc },
      genres,
      rating: { aggregateRating: rating },
      startYear: year,
      type,
    };
  }

  function setCardActive(btn, active) {
    btn.dataset.active = active ? "true" : "false";
    btn.innerHTML = active
      ? `${ICON_CHECK}<span class="wl-btn-label"></span>`
      : `${ICON_BOOKMARK}<span class="wl-btn-label"></span>`;
  }

})();
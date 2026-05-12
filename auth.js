// auth.js — F Nights Authentication Manager
// Fully localStorage-based — no backend required.

(function () {
  "use strict";

  const TOKEN_KEY  = "fn_token";
  const USER_KEY   = "fn_user";
  const USERS_KEY  = "fn_users";
  const WL_PREFIX  = "fn_wl_";

  // ── Helpers ────────────────────────────────────────────────────────────
  function getUsers() {
    try { return JSON.parse(localStorage.getItem(USERS_KEY)) || {}; } catch { return {}; }
  }
  function saveUsers(u) { localStorage.setItem(USERS_KEY, JSON.stringify(u)); }
  function wlKey(email) { return WL_PREFIX + email; }
  function getWL(email) {
    try { return JSON.parse(localStorage.getItem(wlKey(email))) || []; } catch { return []; }
  }
  function saveWL(email, items) { localStorage.setItem(wlKey(email), JSON.stringify(items)); }
  function currentEmail() { return Auth.getUser()?.email || null; }

  // ── Public Auth API ────────────────────────────────────────────────────
  window.Auth = {
    isLoggedIn() {
      return !!localStorage.getItem(TOKEN_KEY);
    },

    getToken() {
      return localStorage.getItem(TOKEN_KEY);
    },

    getUser() {
      try { return JSON.parse(localStorage.getItem(USER_KEY)) || null; }
      catch { return null; }
    },

    async login(email, password) {
      const users = getUsers();
      const user  = users[email];
      if (!user)             throw new Error("No account found with that email.");
      if (user.password !== btoa(password)) throw new Error("Incorrect password.");
      const token = btoa(email + ":" + Date.now());
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify({ email, name: user.name }));
      return { email, name: user.name };
    },

    async register(email, password, name) {
      const users = getUsers();
      if (users[email]) throw new Error("An account with this email already exists.");
      users[email] = { password: btoa(password), name: name || email.split("@")[0] };
      saveUsers(users);
      const token = btoa(email + ":" + Date.now());
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify({ email, name: users[email].name }));
      return { email, name: users[email].name };
    },

    logout() {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      window.location.href = "index.html";
    },
  };

  // ── WatchlistAPI — localStorage based ─────────────────────────────────
  window.WatchlistAPI = {

    async getAll(sort = "addedAt", order = "desc", genre = "") {
      const email = currentEmail();
      if (!email) throw new Error("Not logged in");
      let items = getWL(email);

      if (genre) items = items.filter(i => (i.genres || []).includes(genre));

      items.sort((a, b) => {
        if (sort === "rating")       return (b.rating || 0) - (a.rating || 0);
        if (sort === "primaryTitle") return (a.primaryTitle || "").localeCompare(b.primaryTitle || "");
        if (sort === "startYear")    return (b.startYear || 0) - (a.startYear || 0);
        // default: addedAt
        return new Date(b.addedAt || 0) - new Date(a.addedAt || 0);
      });

      if (order === "asc") items.reverse();
      return items;
    },

    async add(movie) {
      const email = currentEmail();
      if (!email) throw new Error("Not logged in");
      const items = getWL(email);
      const exists = items.find(i => i.imdbId === movie.id);
      if (exists) throw new Error("Already in watchlist");

      const item = {
        imdbId:       movie.id,
        primaryTitle: movie.primaryTitle || "Unknown",
        posterUrl:    movie.primaryImage?.url || "",
        genres:       movie.genres || [],
        rating:       movie.rating?.aggregateRating || 0,
        startYear:    movie.startYear || "",
        type:         movie.type || "",
        addedAt:      new Date().toISOString(),
      };

      items.unshift(item);
      saveWL(email, items);
      return item;
    },

    async remove(imdbId) {
      const email = currentEmail();
      if (!email) throw new Error("Not logged in");
      const items = getWL(email).filter(i => i.imdbId !== imdbId);
      saveWL(email, items);
      return { success: true };
    },

    async check(imdbId) {
      if (!Auth.isLoggedIn()) return { inWatchlist: false };
      const email = currentEmail();
      if (!email) return { inWatchlist: false };
      const items = getWL(email);
      return { inWatchlist: items.some(i => i.imdbId === imdbId) };
    },

    async getGenres() {
      const email = currentEmail();
      if (!email) return { genres: [] };
      const items  = getWL(email);
      const genres = [...new Set(items.flatMap(i => i.genres || []))].sort();
      return { genres };
    },
  };

  // ── Inject auth UI into nav ────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", () => {
    injectNavAuth();
  });

  function injectNavAuth() {
    const nav = document.querySelector(".nav-inner");
    if (!nav) return;

    const existing = nav.querySelector(".nav-auth");
    if (existing) existing.remove();

    const authArea = document.createElement("div");
    authArea.className = "nav-auth";

    if (Auth.isLoggedIn()) {
      const user     = Auth.getUser();
      const initials = user?.name
        ? user.name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2)
        : (user?.email?.[0] || "U").toUpperCase();

      authArea.innerHTML = `
        <a href="watchlist.html" class="nav-wl-link">Watchlist</a>
        <div class="nav-avatar" title="${user?.email || ""}">${initials}</div>
        <button class="nav-logout-btn" id="navLogoutBtn">Sign Out</button>
      `;
    } else {
      authArea.innerHTML = `<a href="login.html" class="nav-login-btn">Sign In</a>`;
    }

    nav.appendChild(authArea);

    const logoutBtn = authArea.querySelector("#navLogoutBtn");
    if (logoutBtn) logoutBtn.addEventListener("click", () => Auth.logout());
  }

})();

// ── Toast utility (global) ─────────────────────────────────────────────────
window.showToast = function (msg, type = "info") {
  document.querySelectorAll(".fn-toast").forEach(t => t.remove());
  const t = document.createElement("div");
  t.className = `fn-toast fn-toast-${type}`;
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add("fn-toast-in"));
  setTimeout(() => {
    t.classList.remove("fn-toast-in");
    setTimeout(() => t.remove(), 400);
  }, 3000);
};
// search.js — search.html

document.addEventListener("DOMContentLoaded", () => {
  const API_BASE     = "https://api.imdbapi.dev";
  const container    = document.getElementById("movieContainer");
  const loader       = document.getElementById("loader");
  const searchBtn    = document.getElementById("searchBtn");
  const searchInput  = document.getElementById("searchInput");
  const pageTitle    = document.getElementById("pageTitle");
  const pageSubtitle = document.getElementById("pageSubtitle");

  if (!container) return;

  const ratingColor = r => {
    if (!r || r === "N/A") return "#888";
    const n = parseFloat(r);
    if (n >= 7.5) return "#f5c518";
    if (n >= 6)   return "#a8c56e";
    if (n >= 5)   return "#e8a838";
    return "#e05252";
  };

  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const fmtDate = r => {
    if (!r) return null;
    const y  = r.year  || (r.date ? r.date.split("-")[0] : null);
    const mo = r.month || (r.date ? parseInt(r.date.split("-")[1]) : null);
    const dy = r.day   || (r.date ? parseInt(r.date.split("-")[2]) : null);
    if (!y) return null;
    if (mo && dy) return `${MONTHS[mo-1]} ${parseInt(dy)}, ${y}`;
    if (mo)       return `${MONTHS[mo-1]} ${y}`;
    return String(y);
  };

  const buildCard = item => {
    const img    = item.primaryImage?.url || "";
    const title  = item.primaryTitle || item.originalTitle || "No Title";
    const rating = item.rating?.aggregateRating ?? null;
    const year   = item.startYear ?? "N/A";
    const genres = (item.genres || []).slice(0, 3).join(" · ") || "N/A";
    const type   = item.type ?? "Unknown";
    const id     = item.id || "";
    const url    = id ? `movie.html?id=${encodeURIComponent(id)}` : "#";

    return `
      <div class="movie-card" data-id="${id}" onclick="window.location='${url}'">
        <div class="card-poster">
          <img src="${img}" alt="${title}" loading="lazy"
               onerror="this.onerror=null;this.src='https://via.placeholder.com/300x450/1a1a1a/555?text=No+Image'">
          <div class="card-badge">${type}</div>
          ${rating
            ? `<div class="card-rating" style="color:${ratingColor(rating)}">⭐ ${rating}</div>`
            : `<div class="card-rating" style="color:#888">🔮 Unrated</div>`}
        </div>
        <div class="card-info">
          <h3 class="card-title">${title}</h3>
          <div class="card-meta">
            <span class="release-date">📅 ${year}</span>
            <span class="genres">${genres}</span>
          </div>
        </div>
      </div>`;
  };

  const attachReleaseDates = async items => {
    const BATCH = 10;
    for (let i = 0; i < items.length; i += BATCH) {
      await Promise.allSettled(
        items.slice(i, i + BATCH).map(async m => {
          if (!m.id) return;
          try {
            const res  = await fetch(`${API_BASE}/titles/${m.id}/releaseDates`);
            const json = await res.json();
            const dates = Array.isArray(json.releaseDates) ? json.releaseDates
                        : Array.isArray(json) ? json : [];
            if (!dates.length) return;

            const theatrical = dates.filter(r =>
              (r.releaseType || r.type || "").toLowerCase().includes("theatrical")
            );
            const pool = theatrical.length ? theatrical : dates;
            pool.sort((a, b) => {
              const da = a.date || `${a.year||0}-${String(a.month||1).padStart(2,"0")}-${String(a.day||1).padStart(2,"0")}`;
              const db = b.date || `${b.year||0}-${String(b.month||1).padStart(2,"0")}-${String(b.day||1).padStart(2,"0")}`;
              return da.localeCompare(db);
            });

            const formatted = fmtDate(pool[0]);
            if (!formatted) return;

            const card = container.querySelector(`.movie-card[data-id="${m.id}"]`);
            if (card) {
              const el = card.querySelector(".release-date");
              if (el) el.textContent = `📅 ${formatted}`;
            }
          } catch (_) {}
        })
      );
    }
  };

  const fetchResults = async query => {
    loader.style.display = "flex";
    container.innerHTML = "";
    pageTitle.textContent    = `Search: "${query}"`;
    pageSubtitle.textContent = "Loading…";
    document.title           = `${query} – F Nights`;
    searchInput.value        = query;

    try {
      const res  = await fetch(`${API_BASE}/search/titles?query=${encodeURIComponent(query)}&limit=50`);
      const json = await res.json();
      const list = Array.isArray(json.titles) ? json.titles : (Array.isArray(json) ? json : []);

      if (!list.length) {
        container.innerHTML = `<div class="empty-state">No results found for "<b>${query}</b>"</div>`;
        pageSubtitle.textContent = "0 results found";
      } else {
        container.innerHTML = list.map(buildCard).join("");
        pageSubtitle.textContent = `${list.length} result(s) found`;
        // Silently fetch & patch release dates
        attachReleaseDates(list);
      }
    } catch (e) {
      container.innerHTML = `<div class="empty-state">⚠️ Failed to load. Check your connection.</div>`;
      pageSubtitle.textContent = "";
    } finally {
      loader.style.display = "none";
    }
  };

  const goSearch = q => {
    if (!q.trim()) return;
    const newUrl = `search.html?q=${encodeURIComponent(q.trim())}`;
    history.pushState({ q: q.trim() }, "", newUrl);
    window.scrollTo({ top: 0, behavior: "instant" });
    fetchResults(q.trim());
  };

  window.addEventListener("popstate", e => {
    const q = e.state?.q ?? new URLSearchParams(window.location.search).get("q") ?? "";
    if (q) { fetchResults(q); window.scrollTo({ top: 0, behavior: "instant" }); }
    else   { window.location.href = "index.html"; }
  });

  searchBtn.addEventListener("click",  e => { e.preventDefault(); goSearch(searchInput.value); });
  searchInput.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); goSearch(searchInput.value); } });

  const initQ = new URLSearchParams(window.location.search).get("q") ?? "";
  if (initQ) { history.replaceState({ q: initQ }, "", window.location.href); fetchResults(initQ); }
  else       { window.location.href = "index.html"; }
});
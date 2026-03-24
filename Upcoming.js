// upcoming.js — F Nights | Upcoming + Predict
// Only shows titles with NO rating (truly unreleased / unrated)
// Cards show release date. Clicking opens ML prediction modal.

document.addEventListener("DOMContentLoaded", async () => {
  const container    = document.getElementById("upcomingContainer");
  const loader       = document.getElementById("loader");
  const modal        = document.getElementById("predModal");
  const modalContent = document.getElementById("modalContent");
  const modalClose   = document.getElementById("modalClose");

  if (!container) return;

  const setLoader = show => { loader.style.display = show ? "flex" : "none"; };

  // ── Format a release date from the API ──────────────────────────────────
  const fmtReleaseDate = r => {
    if (!r) return null;
    const y = r.year  || (r.date ? r.date.split("-")[0] : null);
    const m = r.month || (r.date ? r.date.split("-")[1] : null);
    const d = r.day   || (r.date ? r.date.split("-")[2] : null);
    if (!y) return null;
    if (m && d) {
      const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
      return `${months[parseInt(m)-1]} ${parseInt(d)}, ${y}`;
    }
    if (m) {
      const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
      return `${months[parseInt(m)-1]} ${y}`;
    }
    return String(y);
  };

  // ── Build card ───────────────────────────────────────────────────────────
  const buildCard = (item, index) => {
    const img      = item.primaryImage?.url || "";
    const title    = item.primaryTitle || item.originalTitle || "No Title";
    const year     = item.startYear ?? "TBA";
    const genres   = (item.genres || []).slice(0, 3).join(" · ") || "N/A";
    const type     = (item.type ?? "").replace(/([A-Z])/g, " $1").trim().toUpperCase() || "MOVIE";
    const relDate  = item._releaseDate || null;  // injected below during fetch

    return `
      <div class="movie-card upcoming-card" data-index="${index}">
        <div class="card-poster">
          <img src="${img}" alt="${title}" loading="lazy"
               onerror="this.onerror=null;this.src='https://via.placeholder.com/300x450/1a1a1a/555?text=No+Image'">
          <div class="card-badge upcoming-tag">🔮 Upcoming</div>
          <div class="predict-badge">🤖 Predict</div>
        </div>
        <div class="card-info">
          <h3 class="card-title">${title}</h3>
          <div class="card-meta">
            <span class="year">📅 ${relDate || year}</span>
            <span class="genres">${genres}</span>
          </div>
        </div>
      </div>`;
  };

  let movieData = [];

  // ── Fetch upcoming — only truly unrated titles ───────────────────────────
  const fetchUpcoming = async () => {
    setLoader(true);
    container.innerHTML = "";
    const currentYear = new Date().getFullYear();

    const queries = [
      `https://api.imdbapi.dev/titles?type=movie&limit=100`,
      `https://api.imdbapi.dev/titles?type=tvSeries&limit=50`,
      `https://api.imdbapi.dev/search/titles?query=${currentYear}&limit=50`,
      `https://api.imdbapi.dev/search/titles?query=${currentYear + 1}&limit=30`,
    ];

    let list = [];
    for (const url of queries) {
      try {
        const res  = await fetch(url);
        const json = await res.json();
        const items = Array.isArray(json.titles) ? json.titles : (Array.isArray(json) ? json : []);
        list = [...list, ...items];
      } catch (_) {}
    }

    // Deduplicate
    const seen = new Set();
    list = list.filter(m => {
      if (!m.id || seen.has(m.id)) return false;
      seen.add(m.id); return true;
    });

    // ── STRICT FILTER: NO rating at all ─────────────────────────────────────
    // A title is only "upcoming" if it has zero aggregateRating from the API.
    // Titles that already have a rating have been seen & reviewed — skip them.
    list = list.filter(m => !m.rating?.aggregateRating);

    if (!list.length) {
      container.innerHTML = `<div class="empty-state">📭 No upcoming unrated titles found right now. Check back soon!</div>`;
      setLoader(false);
      return;
    }

    // Sort: future year first, then by title alpha
    list.sort((a, b) => {
      const ya = a.startYear || 0, yb = b.startYear || 0;
      if (yb !== ya) return yb - ya;
      const ta = a.primaryTitle || "", tb = b.primaryTitle || "";
      return ta.localeCompare(tb);
    });

    // Fetch release dates for first 60 in parallel (batched 10 at a time)
    const targets = list.slice(0, 60);
    const BATCH = 10;
    for (let i = 0; i < targets.length; i += BATCH) {
      const batch = targets.slice(i, i + BATCH);
      await Promise.allSettled(batch.map(async m => {
        try {
          const res  = await fetch(`https://api.imdbapi.dev/titles/${m.id}/releaseDates`);
          const json = await res.json();
          const dates = Array.isArray(json.releaseDates) ? json.releaseDates
                      : Array.isArray(json) ? json : [];
          // Pick earliest upcoming theatrical/wide release, else earliest overall
          const today = new Date();
          const upcoming = dates.filter(r => {
            const y = r.year || parseInt((r.date||"").split("-")[0]);
            const mo = r.month || parseInt((r.date||"").split("-")[1]) || 1;
            const dy = r.day   || parseInt((r.date||"").split("-")[2]) || 1;
            if (!y) return false;
            return new Date(y, mo-1, dy) >= today;
          });
          const sorted = (upcoming.length ? upcoming : dates).sort((a, b) => {
            const da = a.date || `${a.year||0}-${String(a.month||1).padStart(2,"0")}-${String(a.day||1).padStart(2,"0")}`;
            const db = b.date || `${b.year||0}-${String(b.month||1).padStart(2,"0")}-${String(b.day||1).padStart(2,"0")}`;
            return da.localeCompare(db);
          });
          if (sorted.length) m._releaseDate = fmtReleaseDate(sorted[0]);
        } catch (_) {}
      }));
    }

    movieData = targets;
    container.innerHTML = movieData.map((m, i) => buildCard(m, i)).join("");
    attachCardListeners();
    setLoader(false);
  };

  // ── Card click → prediction modal ───────────────────────────────────────
  const attachCardListeners = () => {
    document.querySelectorAll(".upcoming-card").forEach(card => {
      card.addEventListener("click", () => {
        const movie = movieData[parseInt(card.dataset.index)];
        if (movie) openPrediction(movie);
      });
    });
  };

  const STEP_LABELS = [
    "🔍 Searching franchise history…",
    "💰 Fetching box office data…",
    "🏆 Checking awards & nominations…",
    "🎭 Scoring cast & director pedigree…",
    "🤖 Running ML prediction model…",
  ];

  const openPrediction = async (movie) => {
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
    modalContent.innerHTML = `
      <div class="pred-loading">
        <div class="pred-loading-header">
          ${movie.primaryImage?.url
            ? `<img src="${movie.primaryImage.url}" class="pred-loading-poster" alt="">`
            : ""}
          <div>
            <div class="pred-loading-title">${movie.primaryTitle || "Unknown"}</div>
            <div class="pred-loading-sub">
              ${movie._releaseDate || movie.startYear || "TBA"}
              · ${(movie.genres || []).join(", ") || "Unknown"}
            </div>
          </div>
        </div>
        <div class="pred-steps" id="predSteps">
          ${STEP_LABELS.map((l, i) => `<div class="pred-step" id="pstep${i}">${l}</div>`).join("")}
        </div>
        <div class="pred-progress-bar"><div class="pred-progress-fill" id="predProgress"></div></div>
      </div>`;

    let stepIdx = 0;
    const stepTimer = setInterval(() => {
      if (stepIdx < STEP_LABELS.length) {
        const el = document.getElementById(`pstep${stepIdx}`);
        if (el) el.classList.add("active");
        const bar = document.getElementById("predProgress");
        if (bar) bar.style.width = ((stepIdx + 1) / STEP_LABELS.length * 80) + "%";
        stepIdx++;
      }
    }, 700);

    try {
      let enriched = movie;
      try {
        const d = await fetch(`https://api.imdbapi.dev/titles/${movie.id}`).then(r => r.json());
        enriched = { ...movie, ...d };
      } catch (_) {}

      const result = await PredictEngine.runFull(enriched);
      clearInterval(stepTimer);
      const bar = document.getElementById("predProgress");
      if (bar) bar.style.width = "100%";
      await new Promise(r => setTimeout(r, 300));
      modalContent.innerHTML = PredictEngine.renderModal(enriched, result);
    } catch (err) {
      clearInterval(stepTimer);
      modalContent.innerHTML = `
        <div style="padding:40px;text-align:center;color:#f44336">
          ⚠️ Prediction failed: ${err.message}<br>
          <button onclick="document.getElementById('predModal').style.display='none'"
            style="margin-top:20px;padding:10px 24px;background:#e60000;border:none;
                   border-radius:8px;color:#fff;cursor:pointer">Close</button>
        </div>`;
    }
  };

  modalClose.addEventListener("click", () => {
    modal.style.display = "none";
    document.body.style.overflow = "";
  });
  modal.addEventListener("click", e => {
    if (e.target === modal) { modal.style.display = "none"; document.body.style.overflow = ""; }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && modal.style.display === "flex") {
      modal.style.display = "none"; document.body.style.overflow = "";
    }
  });

  fetchUpcoming();
});
// movie.js — F Nights Detail Page
// Fetches: /titles/{id} + /credits + /releaseDates + /boxOffice + /images + /awardNominations
// For series: also /seasons + /episodes

document.addEventListener("DOMContentLoaded", async () => {
  const root   = document.getElementById("detailRoot");
  const params = new URLSearchParams(window.location.search);
  const id     = params.get("id");

  if (!id) {
    root.innerHTML = `<div class="empty-state">❌ No movie ID provided. <a href="index.html">← Go back</a></div>`;
    return;
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  const esc = s => String(s)
    .replace(/&/g,"&amp;").replace(/"/g,"&quot;")
    .replace(/'/g,"&#39;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

  const ratingColor = r => {
    const n = parseFloat(r);
    if (n >= 8)   return "#f5c518";
    if (n >= 7)   return "#a8e063";
    if (n >= 5.5) return "#e8a838";
    return "#e05252";
  };

  const starBar = r => {
    const n = parseFloat(r);
    if (isNaN(n)) return "";
    let html = "";
    for (let i = 1; i <= 10; i++) {
      if (i <= Math.floor(n))  html += `<span class="star full">★</span>`;
      else if (i - n < 1)     html += `<span class="star half">★</span>`;
      else                     html += `<span class="star empty">★</span>`;
    }
    return html;
  };

  const fmtRuntime = m => {
    if (!m || isNaN(m)) return null;
    const h = Math.floor(m / 60), min = m % 60;
    return h > 0 ? `${h}h ${min > 0 ? min+"m" : ""}` : `${min}m`;
  };

  const fmtMoney = (amount, currency = "USD") => {
    const n = parseInt(amount);
    if (isNaN(n)) return null;
    const sym = currency === "USD" ? "$" : currency+" ";
    if (n >= 1e9) return `${sym}${(n/1e9).toFixed(2)}B`;
    if (n >= 1e6) return `${sym}${(n/1e6).toFixed(1)}M`;
    if (n >= 1e3) return `${sym}${(n/1e3).toFixed(0)}K`;
    return `${sym}${n.toLocaleString()}`;
  };

  const getName = p => {
    // /credits wraps person data inside a "name" object
    const src = p.name || p;
    return src.displayName || src.fullName || src.name || "";
  };
  const getPhoto = p => {
    const src = p.name || p;
    return src.primaryImage?.url || "";
  };
  const isSeries = t => ["tvSeries","tvMiniSeries","tvShort","tvSpecial"].includes(t);

  try {
    // ── Step 1: fetch movie details first to know if it's a series ───────────
    const movieRes = await fetch(`https://api.imdbapi.dev/titles/${id}`);
    if (!movieRes.ok) throw new Error("Movie fetch failed");
    const movie = await movieRes.json();

    const type      = movie.type ?? "";
    const isTV      = isSeries(type);

    // ── Step 2: fire remaining fetches in parallel ────────────────────────
    const fetchList = [
      fetch(`https://api.imdbapi.dev/titles/${id}/boxOffice`),
      fetch(`https://api.imdbapi.dev/titles/${id}/images`),
      fetch(`https://api.imdbapi.dev/titles/${id}/awardNominations`),
      fetch(`https://api.imdbapi.dev/titles/${id}/credits`),
      fetch(`https://api.imdbapi.dev/titles/${id}/releaseDates`),
      ...(isTV ? [
        fetch(`https://api.imdbapi.dev/titles/${id}/seasons`),
        fetch(`https://api.imdbapi.dev/titles/${id}/episodes`),
      ] : []),
    ];

    const results = await Promise.allSettled(fetchList);
    const safe = async (r) => r.status === "fulfilled" ? r.value.json().catch(() => ({})) : {};

    const boJson  = await safe(results[0]);
    const imgJson = await safe(results[1]);
    const awJson  = await safe(results[2]);
    const crJson  = await safe(results[3]);
    const rdJson  = await safe(results[4]);
    const snJson  = isTV ? await safe(results[5]) : {};
    const epJson  = isTV ? await safe(results[6]) : {};

    // ── Parse movie ────────────────────────────────────────────────────────
    document.title = `${movie.primaryTitle || "Title"} – F Nights`;

    const title      = movie.primaryTitle || movie.originalTitle || "Unknown Title";
    const year       = movie.startYear ?? "";
    const endYear    = movie.endYear ? `–${movie.endYear}` : "";
    const runtimeMin = movie.runtimeSeconds
      ? Math.round(movie.runtimeSeconds / 60)
      : (movie.runtimeMinutes ?? null);
    const runtimeFmt = fmtRuntime(runtimeMin) || "N/A";
    const rating     = movie.rating?.aggregateRating;
    const votes      = movie.rating?.voteCount;
    const plot       = typeof movie.plot === "string"
      ? movie.plot
      : (movie.plot?.plotText?.plainText || movie.plot?.text || movie.description || "");
    const genres     = movie.genres || [];
    const primaryImg = movie.primaryImage?.url || "";
    const imdbUrl    = `https://www.imdb.com/title/${id}`;

    // ── Parse credits (/credits API: each item = { name:{...}, category, characters, episodeCount })
    const creditsList = Array.isArray(crJson.credits) ? crJson.credits
                      : Array.isArray(crJson)         ? crJson : [];

    // Group by category (actor / actress / director / writer / producer / composer …)
    const byCategory = {};
    creditsList.forEach(c => {
      const cat = (c.category || "other").toLowerCase();
      if (!byCategory[cat]) byCategory[cat] = [];
      byCategory[cat].push(c);
    });

    // Merge actor + actress, deduplicate by name.id
    const actorList = [...(byCategory["actor"]||[]), ...(byCategory["actress"]||[])];
    const seenIds   = new Set();
    const actors    = actorList.filter(c => {
      const pid = c.name?.id || c.id;
      if (seenIds.has(pid)) return false;
      seenIds.add(pid);
      return true;
    }).slice(0, 20);

    // Fall back to movie.stars if credits returned no actors
    const castSource = actors.length > 0
      ? actors
      : (movie.stars || movie.cast || movie.principals || []).slice(0, 12);

    const creditDirectors = (byCategory["director"]||[]).map(getName).filter(Boolean);
    const creditWriters   = [...(byCategory["writer"]||[]), ...(byCategory["screenplay"]||[])].map(getName).filter(Boolean);
    const producers       = (byCategory["producer"]||byCategory["executive producer"]||[]).slice(0, 6);
    const composers       = (byCategory["composer"]||byCategory["music"]||byCategory["original music composer"]||[]).slice(0, 4);

    const directors = creditDirectors.length ? creditDirectors : (movie.directors||[]).map(getName).filter(Boolean);
    const writers   = creditWriters.length   ? creditWriters   : (movie.writers  ||[]).map(getName).filter(Boolean);

    // ── Parse release dates ────────────────────────────────────────────────
    const releaseDates = Array.isArray(rdJson.releaseDates) ? rdJson.releaseDates
                       : Array.isArray(rdJson)              ? rdJson : [];
    // Get unique countries, prefer Theatrical, sort by date
    const releasesByCountry = {};
    releaseDates.forEach(r => {
      const country = r.country?.name || r.country || r.countryCode || "Unknown";
      if (!releasesByCountry[country]) releasesByCountry[country] = [];
      releasesByCountry[country].push(r);
    });
    // Pick best release per country (prefer "Theatrical")
    const topReleases = Object.entries(releasesByCountry)
      .map(([country, dates]) => {
        const best = dates.find(d => (d.releaseType||"").toLowerCase().includes("theatrical"))
                  || dates[0];
        return { country, ...best };
      })
      .filter(r => r.date || r.day)
      .sort((a,b) => {
        const da = a.date || `${a.year||""}-${String(a.month||1).padStart(2,"0")}-${String(a.day||1).padStart(2,"0")}`;
        const db = b.date || `${b.year||""}-${String(b.month||1).padStart(2,"0")}-${String(b.day||1).padStart(2,"0")}`;
        return da.localeCompare(db);
      })
      .slice(0, 8);

    const fmtReleaseDate = r => {
      if (r.date) return r.date;
      if (r.year) {
        const m = r.month ? String(r.month).padStart(2,"0") : null;
        const d = r.day   ? String(r.day).padStart(2,"0")   : null;
        return [r.year, m, d].filter(Boolean).join("-");
      }
      return "";
    };

    // ── Box office ─────────────────────────────────────────────────────────
    const budget    = boJson.productionBudget;
    const domestic  = boJson.domesticGross || boJson.openingWeekendGross;
    const worldwide = boJson.worldwideGross;
    const hasBo     = budget || domestic || worldwide;

    let roiHTML = "";
    if (budget?.amount && worldwide?.amount) {
      const b = parseInt(budget.amount), w = parseInt(worldwide.amount);
      if (b > 0 && w > 0) {
        const roi = ((w/b)*100).toFixed(0);
        const hit = w > b * 2;
        roiHTML = `
          <div class="bo-roi-bar">
            <div class="bo-roi-fill ${hit?"hit":"flop"}" style="width:${Math.min((w/b)*50,100)}%"></div>
          </div>
          <div class="bo-roi-label ${hit?"hit":"flop"}">
            ${hit?"✅ Profitable":"⚠️ Not yet profitable"} — ${roi}% of budget recovered
          </div>`;
      }
    }

    // ── Rating donut ───────────────────────────────────────────────────────
    const donutHTML = (() => {
      if (!rating) return "";
      const pct = parseFloat(rating)/10, r2=42, cx=50, cy=50;
      const circ = 2*Math.PI*r2, col = ratingColor(rating);
      return `
        <div class="rating-donut-wrap">
          <svg viewBox="0 0 100 100" class="rating-donut">
            <circle cx="${cx}" cy="${cy}" r="${r2}" fill="none" stroke="#222" stroke-width="10"/>
            <circle cx="${cx}" cy="${cy}" r="${r2}" fill="none" stroke="${col}" stroke-width="10"
              stroke-dasharray="${pct*circ} ${circ-pct*circ}"
              stroke-dashoffset="${circ*0.25}" stroke-linecap="round"/>
            <text x="${cx}" y="${cy-5}" text-anchor="middle" fill="${col}"
              font-size="20" font-weight="bold" font-family="Bebas Neue,sans-serif">${rating}</text>
            <text x="${cx}" y="${cy+13}" text-anchor="middle" fill="#888"
              font-size="10" font-family="DM Sans,sans-serif">/ 10</text>
          </svg>
          <div class="donut-label">
            <div class="star-row">${starBar(rating)}</div>
            ${votes ? `<div class="votes-count">${Number(votes).toLocaleString()} votes</div>` : ""}
          </div>
        </div>`;
    })();

    // ── Runtime bar ────────────────────────────────────────────────────────
    const runtimeHTML = runtimeMin ? `
      <div class="runtime-bar-wrap">
        <div class="runtime-label">⏱ ${runtimeFmt}</div>
        <div class="runtime-track">
          <div class="runtime-fill" style="width:${Math.min((runtimeMin/180)*100,100)}%"></div>
        </div>
        <div class="runtime-scale"><span>1h</span><span>2h</span><span>3h+</span></div>
      </div>` : "";

    // ── Cast & Crew HTML ───────────────────────────────────────────────────
    const castHTML = castSource.length > 0 ? `
      <div class="cast-scroll">
        ${castSource.map(c => {
          const name   = getName(c) || "Unknown";
          const photo  = getPhoto(c);
          const init   = (name[0]||"?").toUpperCase();
          // characters can be array of strings or array of objects
          const chars  = (c.characters || c.characterNames || [])
            .map(ch => typeof ch === "string" ? ch : (ch.name || ch.displayName || ""))
            .filter(Boolean).slice(0,2).join(", ");
          return `
            <div class="cast-card">
              <div class="cast-photo">
                ${photo
                  ? `<img src="${esc(photo)}" alt="${esc(name)}"
                         onerror="this.onerror=null;this.parentNode.innerHTML='<div class=cast-init>${init}</div>'">`
                  : `<div class="cast-init">${init}</div>`}
              </div>
              <div class="cast-name">${esc(name)}</div>
              ${chars ? `<div class="cast-char">as ${esc(chars)}</div>` : ""}
            </div>`;
        }).join("")}
      </div>` : `<p class="muted-note">Cast info unavailable.</p>`;

    // ── Crew groups HTML ───────────────────────────────────────────────────
    const buildCrewRow = (label, people) => {
      if (!people.length) return "";
      const names = people.map(p => {
        const n    = getName(p);
        const job  = p.job || p.episodeCount ? (p.job ? ` <span class="crew-job">(${esc(p.job)})</span>` : "") : "";
        return `<span class="crew-person">${esc(n)}${job}</span>`;
      }).join("");
      return `<div class="crew-row"><span class="crew-label">${label}</span><span class="crew-names">${names}</span></div>`;
    };

    const crewHTML = `
      <div class="crew-block">
        ${buildCrewRow("🎬 Director",   (movie.directors||[]).length ? movie.directors.map(d=>({...d})) : creditDirectors.map(n=>({displayName:n})))}
        ${buildCrewRow("✍️ Writers",    (movie.writers||[]).length   ? movie.writers.map(w=>({...w}))   : creditWriters.map(n=>({displayName:n}))  )}
        ${buildCrewRow("🎵 Music",      composers)}
        ${buildCrewRow("🎥 Producers",  producers)}
      </div>`;

    // ── Release dates HTML ─────────────────────────────────────────────────
    const releasesHTML = topReleases.length ? `
      <div class="releases-block">
        ${topReleases.map(r => {
          const dateStr = fmtReleaseDate(r);
          const rtype   = r.releaseType || r.type || "";
          return `
            <div class="release-item">
              <span class="release-flag">${r.countryCode ? countryFlag(r.countryCode) : "🌐"}</span>
              <span class="release-country">${esc(r.country)}</span>
              <span class="release-date">${esc(dateStr)}</span>
              ${rtype ? `<span class="release-type">${esc(rtype)}</span>` : ""}
            </div>`;
        }).join("")}
      </div>` : "";

    // ── Unreleased detection ────────────────────────────────────────────────
    // A title is "not yet released" if:
    //  - No release date has passed today, OR
    //  - voteCount is below threshold (< 200 = barely seen), OR
    //  - startYear is in the future
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const parseReleaseDate = r => {
      const y = r.year  || (r.date ? parseInt(r.date) : null);
      const m = r.month || (r.date ? parseInt(r.date.split("-")[1]) : 1);
      const d = r.day   || (r.date ? parseInt(r.date.split("-")[2]) : 1);
      if (!y || isNaN(y)) return null;
      return new Date(y, (m || 1) - 1, d || 1);
    };

    const allRelDates  = releaseDates.map(parseReleaseDate).filter(Boolean);
    const earliestDate = allRelDates.length
      ? new Date(Math.min(...allRelDates.map(d => d.getTime())))
      : null;

    const voteCount   = movie.rating?.voteCount ?? 0;
    const isUnreleased =
      (earliestDate && earliestDate > today) ||
      (!earliestDate && (movie.startYear ?? 0) > today.getFullYear()) ||
      (!rating && voteCount < 200);

    // ── Box office HTML ────────────────────────────────────────────────────
    const boHTML = hasBo ? `
      <section class="detail-section">
        <h3 class="section-label">Box Office</h3>
        <div class="bo-grid">
          ${budget?.amount ? `
            <div class="bo-card">
              <div class="bo-icon">💰</div>
              <div class="bo-label">Production Budget</div>
              <div class="bo-amount">${fmtMoney(budget.amount, budget.currency)}</div>
            </div>` : ""}
          ${domestic?.amount ? `
            <div class="bo-card">
              <div class="bo-icon">🇺🇸</div>
              <div class="bo-label">${boJson.openingWeekendGross?"Opening Weekend":"Domestic Gross"}</div>
              <div class="bo-amount">${fmtMoney(domestic.amount, domestic.currency)}</div>
            </div>` : ""}
          ${worldwide?.amount ? `
            <div class="bo-card bo-card-highlight">
              <div class="bo-icon">🌍</div>
              <div class="bo-label">Worldwide Gross</div>
              <div class="bo-amount">${fmtMoney(worldwide.amount, worldwide.currency)}</div>
            </div>` : ""}
        </div>
        ${roiHTML}
      </section>` : "";

    // ── Images ─────────────────────────────────────────────────────────────
    const allImages  = Array.isArray(imgJson.images) ? imgJson.images : [];
    const stills     = allImages.filter(i => i.type==="still_frame").slice(0,12);
    const bts        = allImages.filter(i => i.type==="behind_the_scenes").slice(0,4);
    const posters    = allImages.filter(i => i.type==="poster").slice(0,4);
    const galleryImgs= [...stills,...bts,...posters].slice(0,14);

    const galleryHTML = galleryImgs.length > 0 ? `
      <section class="detail-section">
        <h3 class="section-label">Photos</h3>
        <div class="img-gallery">
          ${galleryImgs.map((img,i) => `
            <div class="gallery-item ${img.width>img.height?"wide":""}"
                 onclick="openLightbox('${esc(img.url)}')">
              <img src="${esc(img.url)}" alt="Photo ${i+1}" loading="lazy"
                   onerror="this.parentNode.remove()">
              <div class="gallery-type-badge">${(img.type||"").replace(/_/g," ")}</div>
            </div>`).join("")}
        </div>
      </section>` : "";

    // ── Awards ─────────────────────────────────────────────────────────────
    const awStats = awJson.stats || {};
    const awList  = Array.isArray(awJson.awardNominations) ? awJson.awardNominations : [];
    const wins    = awList.filter(a => a.isWinner);

    const awardsHTML = wins.length ? `
      <section class="detail-section">
        <h3 class="section-label">Awards</h3>
        <div class="awards-stats">
          <div class="award-stat win">
            <div class="award-stat-num">${awStats.winCount||wins.length}</div>
            <div class="award-stat-label">🏆 Win${(awStats.winCount||wins.length)>1?"s":""}</div>
          </div>
          ${awStats.nominationCount ? `
          <div class="award-stat nom">
            <div class="award-stat-num">${awStats.nominationCount}</div>
            <div class="award-stat-label">🎖️ Nomination${awStats.nominationCount>1?"s":""}</div>
          </div>` : ""}
        </div>
        <div class="awards-list">${wins.map(a=>buildAwardCard(a)).join("")}</div>
      </section>` : "";

    // ── Seasons & Episodes (TV only) ────────────────────────────────────────
    let episodesHTML = "";
    let validSeasons = [];   // hoisted so render template can read it
    if (isTV) {
      const seasons  = Array.isArray(snJson.seasons)  ? snJson.seasons  : [];
      const episodes = Array.isArray(epJson.episodes) ? epJson.episodes : [];

      // Group episodes by season
      const bySeasonMap = {};
      episodes.forEach(ep => {
        const key = String(ep.season || "1");
        if (!bySeasonMap[key]) bySeasonMap[key] = [];
        bySeasonMap[key].push(ep);
      });
      // Sort episodes within each season
      Object.values(bySeasonMap).forEach(arr =>
        arr.sort((a,b) => (a.episodeNumber||0)-(b.episodeNumber||0))
      );

      const seasonKeys = seasons.length
        ? seasons.map(s => String(s.season))
        : [...new Set(episodes.map(ep => String(ep.season||"1")))].sort((a,b)=>Number(a)-Number(b));

      // Filter out seasons with no real episodes (placeholder title = not aired yet)
      validSeasons = seasonKeys.filter(s => {
        const eps = bySeasonMap[s] || [];
        return eps.some(e => e.title && !e.title.startsWith("Episode #"));
      });

      if (validSeasons.length > 0) {
        const buildEpCard = ep => {
          const epImg   = ep.primaryImage?.url || "";
          const epTitle = ep.title || `Episode ${ep.episodeNumber}`;
          const epNum   = ep.episodeNumber || "";
          const epRat   = ep.rating?.aggregateRating || "";
          const epVotes = ep.rating?.voteCount || "";
          const epPlot  = ep.plot || "";
          const epMin   = ep.runtimeSeconds ? Math.round(ep.runtimeSeconds/60) : null;
          const epDur   = fmtRuntime(epMin);
          const epDate  = ep.releaseDate
            ? `${ep.releaseDate.year}-${String(ep.releaseDate.month||1).padStart(2,"0")}-${String(ep.releaseDate.day||1).padStart(2,"0")}`
            : "";
          return `
            <div class="ep-card">
              <div class="ep-thumb">
                ${epImg
                  ? `<img src="${esc(epImg)}" alt="${esc(epTitle)}" loading="lazy"
                          onerror="this.onerror=null;this.style.display='none'">`
                  : `<div class="ep-no-thumb">▶</div>`}
                ${epDur ? `<div class="ep-dur">${epDur}</div>` : ""}
              </div>
              <div class="ep-info">
                <div class="ep-header">
                  <span class="ep-num">E${epNum}</span>
                  <span class="ep-title">${esc(epTitle)}</span>
                  ${epRat ? `<span class="ep-rating" style="color:${ratingColor(epRat)}">⭐ ${epRat}</span>` : ""}
                </div>
                ${epDate ? `<div class="ep-date">${epDate}${epVotes ? ` · ${Number(epVotes).toLocaleString()} votes` : ""}</div>` : ""}
                ${epPlot ? `<p class="ep-plot">${esc(epPlot)}</p>` : ""}
              </div>
            </div>`;
        };

        const tabsHTML = validSeasons.map((s,i) => {
          const snInfo = seasons.find(x => String(x.season)===s);
          const count  = (bySeasonMap[s]||[]).length;
          return `
            <button class="season-tab ${i===0?"active":""}"
                    onclick="switchSeason('${s}',this)">
              Season ${s}
              <span class="season-ep-count">${snInfo?.episodeCount||count} ep</span>
            </button>`;
        }).join("");

        const panelsHTML = validSeasons.map((s,i) => `
          <div class="season-panel ${i===0?"active":""}" data-season="${s}">
            ${(bySeasonMap[s]||[]).map(buildEpCard).join("")}
          </div>`).join("");

        episodesHTML = `
          <section class="detail-section" id="episodesSection">
            <h3 class="section-label">Episodes</h3>
            <div class="season-tabs">${tabsHTML}</div>
            <div class="season-panels">${panelsHTML}</div>
          </section>`;
      }
    }

    // ── Similar titles ─────────────────────────────────────────────────────
    let similarHTML = "";
    try {
      const simRes  = await fetch(`https://api.imdbapi.dev/titles/${id}/related`);
      const simJson = await simRes.json();
      const simList = (Array.isArray(simJson.titles)?simJson.titles
                      :Array.isArray(simJson)?simJson:[]).slice(0,8);
      if (simList.length) {
        similarHTML = `
          <section class="detail-section">
            <h3 class="section-label">You May Also Like</h3>
            <div class="similar-scroll">
              ${simList.map(s => {
                const sImg=s.primaryImage?.url||"", sTitle=s.primaryTitle||"Unknown";
                const sYear=s.startYear||"", sRat=s.rating?.aggregateRating||"";
                return `
                  <div class="similar-card" onclick="window.location='movie.html?id=${s.id}'">
                    <div class="similar-poster">
                      <img src="${esc(sImg)}" alt="${esc(sTitle)}" loading="lazy"
                           onerror="this.onerror=null;this.src='https://via.placeholder.com/160x240/1a1a1a/555?text=?'">
                      ${sRat?`<div class="similar-rating">⭐ ${sRat}</div>`:""}
                    </div>
                    <div class="similar-title">${esc(sTitle)}</div>
                    ${sYear?`<div class="similar-year">${sYear}</div>`:""}
                  </div>`;
              }).join("")}
            </div>
          </section>`;
      }
    } catch(_) {}

    // ── RENDER ─────────────────────────────────────────────────────────────
    root.innerHTML = `
      <div class="detail-hero">
        <div class="detail-backdrop" style="background-image:url('${esc(primaryImg)}')"></div>
        <div class="hero-gradient"></div>
        <div class="detail-content">
          <div class="detail-poster-wrap">
            <img class="detail-poster-img" src="${esc(primaryImg)}" alt="${esc(title)}"
                 onerror="this.src='https://via.placeholder.com/300x450/1a1a1a/555?text=No+Image'">
          </div>
          <div class="detail-meta">
            ${type ? `<div class="detail-type-badge">${type.replace(/([A-Z])/g," $1").trim().toUpperCase()}</div>` : ""}
            ${isUnreleased ? `<div class="detail-type-badge unreleased-badge">🔮 NOT YET RELEASED</div>` : ""}
            <h1 class="detail-title">${esc(title)}</h1>
            <div class="detail-pills-row">
              ${year ? `<span class="dpill">📅 ${year}${endYear?" "+endYear:""}</span>` : ""}
              ${runtimeMin ? `<span class="dpill">⏱ ${runtimeFmt}</span>` : ""}
              ${isTV && validSeasons?.length ? `<span class="dpill">📺 ${validSeasons.length} Season${validSeasons.length>1?"s":""}</span>` : ""}
              ${genres.map(g=>`<span class="dpill genre-pill">${esc(g)}</span>`).join("")}
            </div>
            ${rating ? `<div class="rating-row">${donutHTML}</div>` : ""}
            ${runtimeHTML}
            ${plot ? `<p class="detail-plot">${esc(plot)}</p>` : ""}
            ${crewHTML}
            ${releasesHTML}
            <div class="detail-actions">
              ${isTV && episodesHTML ? `
                <button class="btn-primary"
                  onclick="document.getElementById('episodesSection')?.scrollIntoView({behavior:'smooth'})">
                  📺 Episodes
                </button>` : ""}
              <a href="${imdbUrl}" target="_blank" class="btn-secondary">IMDb ↗</a>
              <a href="index.html" class="btn-ghost">← Back</a>
            </div>
          </div>
        </div>
      </div>

      <div class="detail-body">
        <section class="detail-section">
          <h3 class="section-label">Cast &amp; Crew</h3>
          <div class="credits-tabs">
            <button class="credits-tab active" onclick="switchCreditsTab('cast',this)">🎭 Cast</button>
            ${(composers.length || producers.length) ? `<button class="credits-tab" onclick="switchCreditsTab('crew',this)">🎬 Full Crew</button>` : ""}
          </div>

          <div class="credits-panel active" id="credits-cast">
            ${castHTML}
          </div>

          ${(composers.length || producers.length) ? `
          <div class="credits-panel" id="credits-crew">
            <div class="full-crew-grid">
              ${directors.length ? `
                <div class="crew-group">
                  <div class="crew-group-label">Direction</div>
                  ${directors.map(n => `<div class="crew-member-row"><span class="crew-member-name">${esc(n)}</span><span class="crew-member-role">Director</span></div>`).join("")}
                </div>` : ""}
              ${writers.length ? `
                <div class="crew-group">
                  <div class="crew-group-label">Writing</div>
                  ${writers.slice(0,6).map(n => `<div class="crew-member-row"><span class="crew-member-name">${esc(n)}</span><span class="crew-member-role">Writer</span></div>`).join("")}
                </div>` : ""}
              ${producers.length ? `
                <div class="crew-group">
                  <div class="crew-group-label">Production</div>
                  ${producers.map(p => `<div class="crew-member-row"><span class="crew-member-name">${esc(getName(p))}</span><span class="crew-member-role">${esc(p.job||"Producer")}</span></div>`).join("")}
                </div>` : ""}
              ${composers.length ? `
                <div class="crew-group">
                  <div class="crew-group-label">Music</div>
                  ${composers.map(p => `<div class="crew-member-row"><span class="crew-member-name">${esc(getName(p))}</span><span class="crew-member-role">Composer</span></div>`).join("")}
                </div>` : ""}
            </div>
          </div>` : ""}
        </section>
        ${isUnreleased ? `<section class="detail-section pred-inline-section" id="predictionSection">
          <h3 class="section-label">🤖 ML Prediction <span class="pred-inline-badge">UNRELEASED</span></h3>
          <div id="predInlineContent" class="pred-inline-loading">
            <div class="pred-inline-steps">
              <div class="pred-step" id="ipstep0">🔍 Searching franchise history…</div>
              <div class="pred-step" id="ipstep1">💰 Fetching box office data…</div>
              <div class="pred-step" id="ipstep2">🏆 Checking awards & nominations…</div>
              <div class="pred-step" id="ipstep3">🎭 Scoring cast & director pedigree…</div>
              <div class="pred-step" id="ipstep4">🤖 Running ML prediction model…</div>
            </div>
            <div class="pred-progress-bar" style="margin-top:16px"><div class="pred-progress-fill" id="ipProgress"></div></div>
          </div>
        </section>` : ""}
        ${episodesHTML}
        ${boHTML}
        ${awardsHTML}
        ${galleryHTML}
        ${similarHTML}
      </div>

      <div id="lightbox" class="modal-overlay" style="display:none"
           onclick="if(event.target===this)closeLightbox()">
        <div class="lightbox-box">
          <button class="modal-close" onclick="closeLightbox()">✕</button>
          <img id="lightboxImg" src="" alt="">
        </div>
      </div>
    `;

  // ── Async inline prediction (runs after main render if unreleased) ──────────
  if (isUnreleased && typeof PredictEngine !== "undefined") {
    (async () => {
      const STEPS = ["ipstep0","ipstep1","ipstep2","ipstep3","ipstep4"];
      let si = 0;
      const stepTimer = setInterval(() => {
        if (si < STEPS.length) {
          const el = document.getElementById(STEPS[si]);
          if (el) el.classList.add("active");
          const bar = document.getElementById("ipProgress");
          if (bar) bar.style.width = ((si+1)/STEPS.length * 80) + "%";
          si++;
        }
      }, 700);

      try {
        const enriched = { ...movie, id, genres, type };
        const result = await PredictEngine.runFull(enriched);

        clearInterval(stepTimer);
        const bar = document.getElementById("ipProgress");
        if (bar) { bar.style.width = "100%"; }
        await new Promise(r => setTimeout(r, 300));

        const section = document.getElementById("predInlineContent");
        if (section) {
          section.innerHTML = buildInlinePredHTML(result, enriched);
        }
      } catch(e) {
        clearInterval(stepTimer);
        const section = document.getElementById("predInlineContent");
        if (section) section.innerHTML = `<div style="color:#888;font-size:13px;padding:12px 0">⚠️ Could not run prediction: ${e.message}</div>`;
      }
    })();
  }

  } catch(err) {
    console.error(err);
    root.innerHTML = `<div class="empty-state">⚠️ Failed to load details.<br><a href="index.html">← Go back</a></div>`;
  }
});

// ── Season tab switcher ────────────────────────────────────────────────────
function switchSeason(season, btn) {
  document.querySelectorAll(".season-tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".season-panel").forEach(p => p.classList.remove("active"));
  btn.classList.add("active");
  const panel = document.querySelector(`.season-panel[data-season="${season}"]`);
  if (panel) panel.classList.add("active");
}

// ── Country code → flag emoji ──────────────────────────────────────────────
function countryFlag(code) {
  if (!code || code.length !== 2) return "🌐";
  return code.toUpperCase().replace(/./g, c =>
    String.fromCodePoint(127397 + c.charCodeAt(0))
  );
}

// ── Credits tab switcher ───────────────────────────────────────────────────
function switchCreditsTab(tab, btn) {
  document.querySelectorAll(".credits-tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".credits-panel").forEach(p => p.classList.remove("active"));
  btn.classList.add("active");
  const panel = document.getElementById(`credits-${tab}`);
  if (panel) panel.classList.add("active");
}
function buildAwardCard(a) {
  const e = s => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const event    = a.event?.name || "";
  const year     = a.year        || "";
  const category = a.category    || a.text || "";
  const nominees = (a.nominees||[]).map(n=>n.displayName||n.name||"").filter(Boolean);
  return `
    <div class="award-card award-win">
      <div class="award-badge">🏆</div>
      <div class="award-info">
        <div class="award-event">${e(event)}${year?` <span class="award-year">${year}</span>`:""}
        </div>
        <div class="award-category">${e(category)}</div>
        ${nominees.length?`<div class="award-nominees">${nominees.map(e).join(", ")}</div>`:""}
      </div>
    </div>`;
}

// ── Lightbox ───────────────────────────────────────────────────────────────
function openLightbox(url) {
  const box=document.getElementById("lightbox"), img=document.getElementById("lightboxImg");
  if (!box||!img) return;
  img.src=url; box.style.display="flex"; document.body.style.overflow="hidden";
}
function closeLightbox() {
  const box=document.getElementById("lightbox");
  if (box) box.style.display="none";
  document.body.style.overflow="";
}
document.addEventListener("keydown", e => { if(e.key==="Escape") closeLightbox(); });
// ── Inline prediction renderer ─────────────────────────────────────────────
// Renders a full prediction breakdown directly on movie.html (no modal)
function buildInlinePredHTML(result, movie) {
  const { predictedRating, confidence, verdict, verdictColor, boVerdict, signals, uncertainty } = result;
  const s         = signals || {};
  const franchise = s.franchise || {};
  const awards    = s.awards    || {};
  const pedigree  = s.pedigree  || {};
  const seasons   = s.seasons   || null;
  const fbo       = s.franchiseBO|| [];

  const ratingColor = r => {
    const n = parseFloat(r);
    if (n>=7.5) return "#4caf50"; if (n>=6.5) return "#8bc34a";
    if (n>=5.5) return "#ff9800"; return "#f44336";
  };
  const color = ratingColor(predictedRating);

  // ── Rating hero ──────────────────────────────────────────────────────────
  const circ = 2 * Math.PI * 36;
  const ratingHero = `
    <div class="pred-inline-hero">
      <div class="pred-inline-score-wrap">
        <svg viewBox="0 0 80 80" class="pred-donut" style="width:110px;height:110px">
          <circle cx="40" cy="40" r="36" fill="none" stroke="#2a2a2a" stroke-width="7"/>
          <circle cx="40" cy="40" r="36" fill="none" stroke="${color}" stroke-width="7"
            stroke-dasharray="${(predictedRating/10*circ).toFixed(1)} ${circ.toFixed(1)}"
            stroke-linecap="round" transform="rotate(-90 40 40)"/>
          <text x="40" y="38" text-anchor="middle" fill="${color}" font-size="18"
            font-weight="700" font-family="Bebas Neue,sans-serif">${predictedRating}</text>
          <text x="40" y="51" text-anchor="middle" fill="#888" font-size="8">/10 PRED</text>
        </svg>
        <div class="pred-inline-conf">Confidence: ${confidence}%</div>
      </div>
      <div class="pred-inline-verdict-wrap">
        <div class="pred-inline-verdict" style="color:${verdictColor}">${verdict}</div>
        <div class="pred-inline-bo">${boVerdict}</div>
        <div class="pred-inline-range">
          Predicted range: <b style="color:${color}">${Math.max(1,predictedRating-(uncertainty||0.6)).toFixed(1)}
          – ${Math.min(10,predictedRating+(uncertainty||0.6)).toFixed(1)}</b>
        </div>
        ${result.source === "precomputed"
          ? `<div class="pred-inline-source">⚡ Pre-computed by pipeline</div>`
          : `<div class="pred-inline-source">🔴 Live prediction</div>`}
      </div>
    </div>`;

  // ── Franchise section ────────────────────────────────────────────────────
  let franchiseHTML = "";
  if (franchise.found && franchise.titles?.length) {
    const trend = franchise.trend > 0.3 ? "↑ Improving" : franchise.trend < -0.3 ? "↓ Declining" : "→ Stable";
    const tColor = franchise.trend > 0.3 ? "#8bc34a" : franchise.trend < -0.3 ? "#f44336" : "#888";
    const rows = franchise.titles.slice(0,6).map(t => `
      <tr>
        <td>${t.title||"?"}</td>
        <td>${t.year||"?"}</td>
        <td style="color:${ratingColor(t.rating)};font-weight:600">⭐ ${t.rating||"N/A"}</td>
        <td style="color:#666;font-size:11px">${t.votes ? parseInt(t.votes).toLocaleString() : "?"}</td>
      </tr>`).join("");
    franchiseHTML = `
      <div class="pred-inline-card">
        <div class="pred-inline-card-title">🎬 Franchise History — ${franchise.base||""}</div>
        <div class="pred-inline-card-meta">
          ${franchise.entries} previous titles
          · Avg: <b>${franchise.avgRating?.toFixed(1)||"?"}</b>
          · Best: <b>${franchise.maxRating?.toFixed(1)||"?"}</b>
          · Trend: <b style="color:${tColor}">${trend}</b>
        </div>
        <div class="pred-table-wrap"><table class="pred-table">
          <thead><tr><th>Title</th><th>Year</th><th>Rating</th><th>Votes</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
      </div>`;
  }

  // ── Box office history ───────────────────────────────────────────────────
  let boHTML = "";
  if (fbo.length) {
    const boRows = fbo.map(b => `
      <tr>
        <td>${b.budget ? "$"+(b.budget/1e6).toFixed(0)+"M" : "N/A"}</td>
        <td>${b.gross  ? "$"+(b.gross/1e6).toFixed(0)+"M"  : "N/A"}</td>
        <td style="color:${b.roi>100?"#8bc34a":b.roi>0?"#ff9800":"#f44336"};font-weight:600">
          ${b.roi != null ? b.roi.toFixed(0)+"%" : "N/A"}
        </td>
        <td>${b.profitable ? "✅ Hit" : "❌ Flop"}</td>
      </tr>`).join("");
    boHTML = `
      <div class="pred-inline-card">
        <div class="pred-inline-card-title">💰 Franchise Box Office History</div>
        <div class="pred-table-wrap"><table class="pred-table">
          <thead><tr><th>Budget</th><th>Gross</th><th>ROI</th><th>Result</th></tr></thead>
          <tbody>${boRows}</tbody>
        </table></div>
      </div>`;
  }

  // ── Awards ───────────────────────────────────────────────────────────────
  let awardsHTML = "";
  if (awards.nominations > 0 || awards.wins > 0) {
    awardsHTML = `
      <div class="pred-inline-card">
        <div class="pred-inline-card-title">🏆 Franchise Awards</div>
        <div class="pred-awards-row">
          <div class="pred-award-stat">
            <span>${awards.wins||0}</span><label>Wins</label>
          </div>
          <div class="pred-award-stat">
            <span>${awards.nominations||0}</span><label>Nominations</label>
          </div>
          <div class="pred-award-stat">
            <span>${awards.majorWins||0}</span><label>Major Awards</label>
          </div>
        </div>
      </div>`;
  }

  // ── Talent pedigree ──────────────────────────────────────────────────────
  let pedigreeHTML = "";
  if (pedigree.directorAvg || pedigree.castAvg) {
    pedigreeHTML = `
      <div class="pred-inline-card">
        <div class="pred-inline-card-title">🎭 Talent Pedigree</div>
        <div class="pred-pedigree-row">
          ${pedigree.directorAvg ? `
            <div class="pred-ped-item">
              <div class="pred-ped-bar">
                <div class="pred-ped-fill" style="width:${(pedigree.directorAvg/10*100).toFixed(0)}%;background:var(--accent)"></div>
              </div>
              <span style="font-size:12px">Director avg filmography: <b>${pedigree.directorAvg.toFixed(1)}</b></span>
            </div>` : ""}
          ${pedigree.castAvg ? `
            <div class="pred-ped-item">
              <div class="pred-ped-bar">
                <div class="pred-ped-fill" style="width:${(pedigree.castAvg/10*100).toFixed(0)}%;background:#f5c518"></div>
              </div>
              <span style="font-size:12px">Cast avg filmography: <b>${pedigree.castAvg.toFixed(1)}</b></span>
            </div>` : ""}
        </div>
      </div>`;
  }

  // ── Season history ───────────────────────────────────────────────────────
  let seasonHTML = "";
  if (seasons?.list?.length) {
    const bars = seasons.list.map(s => {
      const r = parseFloat(s.rating) || 0;
      const c = r>=7.5?"#4caf50":r>=6?"#f5c518":r>=5?"#ff9800":"#f44336";
      return `<div class="pred-season-bar" title="S${s.num}: ${r||"?"}">
        <div style="height:${r?r/10*60:8}px;background:${c};border-radius:3px 3px 0 0;min-height:8px;transition:height 0.5s"></div>
        <span>S${s.num}</span>
      </div>`;
    }).join("");
    seasonHTML = `
      <div class="pred-inline-card">
        <div class="pred-inline-card-title">📺 Previous Season Ratings</div>
        <div class="pred-season-chart">${bars}</div>
        <div class="pred-inline-card-meta">
          ${seasons.count} seasons · Avg: <b>${seasons.avgRating?.toFixed(1)||"?"}</b>
          · Trend: <span style="color:${seasons.trend>0?"#8bc34a":seasons.trend<0?"#f44336":"#888"}">
            ${seasons.trend>0.3?"↑ Improving":seasons.trend<-0.3?"↓ Declining":"→ Stable"}
          </span>
        </div>
      </div>`;
  }

  // ── No data fallback ─────────────────────────────────────────────────────
  const noData = !franchise.found && !awards.nominations && !pedigree.directorAvg && !seasons;
  const noDataHTML = noData ? `
    <div class="pred-inline-card" style="text-align:center;color:#666;padding:20px">
      📭 No prior franchise or cast data found.<br>
      <span style="font-size:12px">Prediction based on genre baseline.</span>
    </div>` : "";

  // ── Footer ───────────────────────────────────────────────────────────────
  const footerHTML = `
    <div class="pred-inline-footer">
      🤖 Prediction by F Nights ML Engine · GradientBoosting + RandomForest ensemble
      · ±${uncertainty||"?"} uncertainty · Based on franchise history, BO data, awards &amp; talent pedigree
    </div>`;

  return ratingHero + franchiseHTML + boHTML + awardsHTML + pedigreeHTML + seasonHTML + noDataHTML + footerHTML;
}
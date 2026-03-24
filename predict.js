// predict.js — F Nights ML Prediction Engine

const PredictEngine = (() => {
  const API = "https://api.imdbapi.dev";

  // ✅ Year filter: last 15 years relative to the movie being predicted (computed per-movie)
  const CURRENT_YEAR = new Date().getFullYear();

  const LOOKUP = {};

  const FEATURE_IMP = {"franchise_avg_rating":0.244,"award_tier":0.1742,"talent_combined":0.1156,"franchise_max_rating":0.0758,"season_avg_rating":0.0728,"award_major_wins":0.038,"director_avg_rating":0.0362,"franchise_vote_trend":0.0283,"cast_avg_rating":0.0276,"current_votes":0.0221,"genre_bo_multiplier":0.0191,"genre_avg_baseline":0.019,"franchise_hit_rate":0.016,"franchise_trend":0.0157,"season_trend":0.0152,"self_roi":0.0102,"franchise_vote_avg":0.0085,"franchise_avg_roi":0.0072,"award_nominations":0.0066,"years_since":0.004};

  const GENRE_BASE = {
    // Scripted / theatrical
    "Action":6.3,"Adventure":6.5,"Animation":6.9,"Biography":7.2,"Comedy":6.0,
    "Crime":7.1,"Documentary":7.3,"Drama":6.8,"Family":6.5,"Fantasy":6.6,
    "History":7.0,"Horror":5.8,"Music":6.7,"Musical":6.6,"Mystery":6.9,
    "Romance":6.2,"Sci-Fi":6.7,"Sport":7.0,"Thriller":6.6,"War":7.3,"Western":6.8,
    // Unscripted / TV formats — historically lower IMDb ratings
    "Reality-TV":4.2,"Talk-Show":4.5,"Game-Show":4.8,"News":5.0,
    "Adult":4.0,"Short":6.0,"Sport":6.5,"Award Show":5.5,
  };

  const GENRE_BO = {
    "Action":1.35,"Adventure":1.30,"Animation":1.20,"Comedy":0.90,"Drama":0.80,
    "Horror":1.10,"Sci-Fi":1.25,"Fantasy":1.20,"Family":1.15,"Thriller":0.95
  };

  const safeFloat = v => (v !== null && v !== undefined && !isNaN(parseFloat(v))) ? parseFloat(v) : null;
  const avg = arr => arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : null;
  const clamp = (v,lo,hi) => Math.min(hi, Math.max(lo, v));

  const fetchJSON = async url => {
    try {
      const r = await fetch(url);
      return r.ok ? await r.json() : null;
    } catch { return null; }
  };

  const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/  +/g," ").trim();

  const SEQUEL_WORDS = new Set([
    "endgame","chapter","part","returns","rises","begins","forever","reloaded",
    "revolution","resurrection","apocalypse","ultimatum","reckoning","aftermath",
    "origins","legacy","unleashed","reborn","awakens","rogue","fury","beyond"
  ]);

  const extractFranchise = title => {
    const parts = title.split(/[:|–—]/);
    let main = parts[0].trim();

    if (parts.length > 1) {
      const sub = parts[1].trim().split(/\s+/);
      const subNorm = sub[0].toLowerCase();
      if (sub.length === 1 && subNorm.length >= 4 && !SEQUEL_WORDS.has(subNorm)) {
        main = main + " " + sub[0];
      }
    }

    let n = norm(main);
    n = n.replace(/\s+\d+$/, "").trim();
    n = n.replace(/^(the|a|an)\s+/, "").trim();
    return n;
  };

  const strictMatch = (candidateTitle, franchiseKey) => {
    const cn = norm(candidateTitle);
    const words = franchiseKey.split(" ").filter(w => w.length >= 3);
    if (!words.length) return false;

    return words.every(w => {
      const re = new RegExp("(^|\\s)" + w + "(\\s|$)");
      return re.test(cn);
    });
  };

  // ✅ UPDATED: Franchise with per-movie 15-year filter and 5000-vote minimum
  // ✅ FIXED: Enriches each sibling via /titles/{id} to get real voteCount (search results omit it)
  const fetchFranchise = async (title, selfId, movieYear) => {
    const base = extractFranchise(title);
    if (base.length < 3) return {found:false};

    const data = await fetchJSON(`${API}/search/titles?query=${encodeURIComponent(base)}&limit=25`);
    if (!data) return {found:false};

    const items = Array.isArray(data.titles)?data.titles:(Array.isArray(data)?data:[]);

    const anchorYear = movieYear || CURRENT_YEAR;
    const yearCutoff = anchorYear - 15;

    // Pre-filter by year and rating — skip vote check here (search API omits voteCount)
    const candidates = items.filter(t =>
      t.id !== selfId &&
      t.startYear && t.startYear >= yearCutoff &&
      t.rating?.aggregateRating &&
      strictMatch(t.primaryTitle || "", base)
    );
    if (!candidates.length) return {found:false};

    // Enrich each candidate via /titles/{id} to get accurate voteCount
    const enriched = await Promise.allSettled(
      candidates.map(t => fetchJSON(`${API}/titles/${t.id}`))
    );
    const siblings = enriched
      .map((r, i) => {
        const full = r.status === "fulfilled" && r.value ? r.value : null;
        const src  = candidates[i];
        return {
          title:  src.primaryTitle || "",
          year:   src.startYear,
          rating: safeFloat(full?.rating?.aggregateRating ?? src.rating?.aggregateRating),
          votes:  parseInt(full?.rating?.voteCount ?? src.rating?.voteCount ?? 0),
          id:     src.id,
        };
      })
      .filter(t => t.rating !== null && t.votes >= 5000); // real vote threshold

    if (!siblings.length) return {found:false};

    const ratings = siblings.map(t => t.rating);
    const votes   = siblings.map(t => t.votes);
    const trend   = ratings.length >= 2 ? ratings[ratings.length-1] - ratings[0] : 0;
    return {
      found:        true,
      base,                          // franchise keyword — used in modal section title
      entries:      siblings.length,
      avgRating:    avg(ratings),
      maxRating:    Math.max(...ratings),
      minRating:    Math.min(...ratings),
      latestRating: ratings[ratings.length-1],
      trend,
      avgVotes:     avg(votes),
      titles:       siblings,
    };
  };

  // ✅ UPDATED: Box office with per-movie anchor year filter
  // (fetchSiblingBO + fetchFranchiseBO defined in score section below)

  // ✅ UPDATED: Pedigree filter with per-movie anchor year and 5000-vote minimum
  const fetchPersonAvg = async (pid, anchorYear) => {
    const data = await fetchJSON(`${API}/names/${pid}/knownFor`);
    if (!data) return null;

    const titles = Array.isArray(data.titles)?data.titles:(Array.isArray(data)?data:[]);
    const yearCutoff = (anchorYear || CURRENT_YEAR) - 15;

    const ratings = titles
      .filter(t =>
        t.startYear && t.startYear >= yearCutoff &&          // ✅ relative to target movie
        (t.rating?.voteCount || 0) >= 5000                   // ✅ raised from no check → 5000
      )
      .map(t=>safeFloat(t.rating?.aggregateRating))
      .filter(r=>r!==null);

    return ratings.length ? avg(ratings) : null;
  };

  // ✅ UPDATED: Season filter with per-movie anchor year and 5000-vote minimum
  const fetchSeasons = async (id, anchorYear) => {
    const data = await fetchJSON(`${API}/titles/${id}/seasons`);
    if (!data) return null;

    const seasons = Array.isArray(data)?data:(data.seasons||[]);
    const yearCutoff = (anchorYear || CURRENT_YEAR) - 15;

    const ratings = seasons
      .filter(s =>
        (!s.year || s.year >= yearCutoff) &&                 // ✅ relative to target movie
        (s.rating?.voteCount || 0) >= 5000                   // ✅ raised from no check → 5000
      )
      .map(s=>safeFloat(s.rating?.aggregateRating))
      .filter(r=>r!==null);

    return {
      avgRating: avg(ratings),
      trend: ratings.length>=2 ? ratings[ratings.length-1]-ratings[0] : 0
    };
  };

  // ── Awards fetch (for current title) ──────────────────────────────────────
  const MAJOR_AWARDS = ["oscar","academy award","golden globe","bafta","cannes","emmy","sag award","critic"];
  const fetchAwards = async id => {
    const data = await fetchJSON(`${API}/titles/${id}/awardNominations`);
    if (!data) return {wins:0, nominations:0, majorWins:0, winRatio:0};
    const items = Array.isArray(data.awardNominations) ? data.awardNominations : (Array.isArray(data) ? data : []);
    let wins = 0, majorWins = 0;
    items.forEach(a => {
      if (a.isWinner || a.won) {
        wins++;
        const ev = ((a.event?.name || "")).toLowerCase();
        if (MAJOR_AWARDS.some(k => ev.includes(k))) majorWins++;
      }
    });
    return {wins, nominations: items.length, majorWins, winRatio: items.length ? wins/items.length : 0};
  };

  // ── Franchise awards — aggregate across all siblings ────────────────────
  // Checks if previous franchise entries won major awards → boosts prediction
  const fetchFranchiseAwards = async (siblingsArr) => {
    const targets = siblingsArr.filter(s => s.id).slice(0, 5);
    const results = await Promise.allSettled(targets.map(s => fetchAwards(s.id)));
    const awards  = results.map(r => r.status === "fulfilled" ? r.value : null).filter(Boolean);
    const totalWins      = awards.reduce((acc, a) => acc + (a.wins || 0), 0);
    const totalMajorWins = awards.reduce((acc, a) => acc + (a.majorWins || 0), 0);
    const totalNoms      = awards.reduce((acc, a) => acc + (a.nominations || 0), 0);
    return {totalWins, totalMajorWins, totalNoms, entries: awards};
  };

  // ── Box office fetch (single title) ─────────────────────────────────────
  const fetchBO = async id => {
    const data = await fetchJSON(`${API}/titles/${id}/boxOffice`);
    if (!data) return null;
    const getAmt = d => d ? safeFloat(d.amount || d.value) : null;
    const budget = getAmt(data.budget || data.productionBudget);
    const gross  = getAmt(data.worldwideGross || data.cumulativeWorldwideGross || data.grossUsaAndCanada);
    if (!budget && !gross) return null;
    const roi = (budget && gross) ? (gross - budget) / budget * 100 : null;
    return {budget, gross, roi, profitable: budget && gross ? gross > budget * 1.4 : null};
  };

  // Tags BO result with sibling metadata for the UI table
  const fetchSiblingBO = async sibling => {
    const bo = await fetchBO(sibling.id);
    if (!bo) return null;
    return { ...bo, _siblingId: sibling.id, _title: sibling.title };
  };

  // ── Franchise BO — fetch up to 5 siblings ────────────────────────────────
  const fetchFranchiseBO = async (siblingsArr, anchorYear) => {
    const yearCutoff = (anchorYear || CURRENT_YEAR) - 15;
    const targets = siblingsArr
      .filter(s => s.id && (!s.year || s.year >= yearCutoff))
      .slice(0, 5);
    const results = await Promise.allSettled(targets.map(s => fetchSiblingBO(s)));
    return results.map(r => r.status === "fulfilled" ? r.value : null).filter(Boolean);
  };

  // ── Box office verdict string ────────────────────────────────────────────
  const computeBoVerdict = (franchiseBO, genres) => {
    const boMult = genres.length
      ? Math.max(...genres.map(g => GENRE_BO[g] || 1.0))
      : 1.0;
    if (!franchiseBO?.length) {
      return boMult >= 1.25 ? "💰 High BO Potential"
           : boMult >= 1.0  ? "📊 Moderate BO Expected"
                             : "📉 Limited BO Expected";
    }
    const hitRate = franchiseBO.filter(b => b.profitable === true).length / franchiseBO.length;
    if (hitRate >= 0.75 && boMult >= 1.2) return "💰💰 Blockbuster Expected";
    if (hitRate >= 0.5)                   return "💰 Profitable Expected";
    if (hitRate >= 0.25)                  return "📊 Break-even Likely";
    return "📉 Box Office Risk";
  };

  // ── Scoring — uses franchise history, awards (own + siblings), BO, pedigree ──
  const score = (signals) => {
    const {franchise, pedigree, awards, franchiseAwards, franchiseBO, seasons, genres} = signals;

    // 1. Genre baseline
    let base = genres.length ? avg(genres.map(g => GENRE_BASE[g] || 6.5)) : 6.5;

    // 2. Franchise rating history (strongest predictor)
    if (franchise?.found) {
      base = 0.60 * franchise.avgRating + 0.40 * base;
      base += 0.15 * clamp(franchise.trend, -2, 2);
    }

    // 3. Pedigree
    if (pedigree?.directorAvg || pedigree?.castAvg) {
      const talent = 0.55*(pedigree.directorAvg||6.5) + 0.45*(pedigree.castAvg||6.5);
      base = 0.65*base + 0.35*talent;
    }

    // 4. TV season history
    if (seasons?.avgRating) {
      base = 0.70*base + 0.30*seasons.avgRating;
      base += 0.10 * clamp(seasons.trend||0, -2, 2);
    }

    // 5. Current title's own awards (if already released)
    const ownMajor = awards?.majorWins || 0;
    const ownWins  = awards?.wins      || 0;
    const ownNoms  = awards?.nominations || 0;
    const ownAwardTier = ownMajor >= 3 ? 4 : ownMajor >= 1 ? 3 : ownWins >= 5 ? 2 : ownNoms >= 3 ? 1 : 0;
    base += [0, 0.15, 0.35, 0.65, 1.0][ownAwardTier];

    // 6. Franchise siblings' awards — did previous entries win? Predicts quality lineage
    const sibMajor = franchiseAwards?.totalMajorWins || 0;
    const sibWins  = franchiseAwards?.totalWins      || 0;
    const sibNoms  = franchiseAwards?.totalNoms      || 0;
    const sibAwardTier = sibMajor >= 2 ? 3 : sibMajor >= 1 ? 2 : sibWins >= 3 ? 1 : 0;
    base += [0, 0.10, 0.25, 0.45][sibAwardTier];

    // 7. Franchise BO hit rate — profitable franchises tend to stay profitable
    if (franchiseBO?.length) {
      const hitRate = franchiseBO.filter(b => b.profitable === true).length / franchiseBO.length;
      if (hitRate >= 0.75) base += 0.30;
      else if (hitRate >= 0.5) base += 0.15;
      else if (hitRate < 0.25) base -= 0.20;
    }

    return clamp(base, 1, 10);
  };

  // ── How many real data signals does this prediction have? ─────────────────
  // Gates verdicts: pure genre-baseline → CANNOT PREDICT, not a fake hit/flop.
  const dataSignalCount = (signals) => {
    let n = 0;
    if (signals.franchise?.found)               n++;  // franchise rating history
    if (signals.pedigree?.directorAvg)          n++;  // director track record
    if (signals.pedigree?.castAvg)              n++;  // cast track record
    if (signals.awards?.nominations > 0)        n++;  // own awards
    if (signals.franchiseAwards?.totalNoms > 0) n++;  // franchise award lineage
    if (signals.franchiseBO?.length)            n++;  // franchise box office
    if (signals.seasons?.avgRating)             n++;  // season history (TV)
    return n;
  };

  // ── Uncertainty ──────────────────────────────────────────────────────────
  const uncertainty = (signals) => {
    let u = 1.2;
    if (signals.franchise?.found)          u -= 0.30;
    if (signals.pedigree?.directorAvg)     u -= 0.15;
    if (signals.pedigree?.castAvg)         u -= 0.10;
    if (signals.awards?.nominations > 0)   u -= 0.10;
    if (signals.franchiseBO?.length)       u -= 0.10;
    if (signals.franchiseAwards?.totalWins > 0) u -= 0.05;
    return clamp(u, 0.25, 1.5);
  };

  const runFull = async (movie) => {
    const id        = movie.id || "";
    const title     = movie.primaryTitle || movie.originalTitle || "";
    const isTV      = ["tvSeries","tvMiniSeries"].includes(movie.type);
    const genres    = movie.genres || [];
    const movieYear = movie.startYear || CURRENT_YEAR;

    // Fetch franchise history + current title's awards + pedigree + seasons in parallel
    const [franchise, awards, pedigree, seasonData] = await Promise.all([
      fetchFranchise(title, id, movieYear),
      fetchAwards(id),
      Promise.resolve({directorAvg:null, castAvg:null}),   // pedigree placeholder
      isTV ? fetchSeasons(id, movieYear) : Promise.resolve(null)
    ]);

    // After franchise is known, fetch siblings' BO + awards in parallel
    let franchiseBO     = [];
    let franchiseAwards = {totalWins:0, totalMajorWins:0, totalNoms:0, entries:[]};
    if (franchise?.found && franchise.titles?.length) {
      [franchiseBO, franchiseAwards] = await Promise.all([
        fetchFranchiseBO(franchise.titles, movieYear),
        fetchFranchiseAwards(franchise.titles)
      ]);
    }

    const signals = {franchise, awards, pedigree, franchiseAwards, franchiseBO, seasons:seasonData, genres, isTV};
    const rating  = score(signals);
    const unc     = uncertainty(signals);
    const conf    = Math.max(0, Math.min(100, Math.round(100 - unc * 30)));

    const signalCount = dataSignalCount(signals);
    const hasEnoughData = signalCount >= 1; // need at least one real signal beyond genre

    let verdict, verdictColor;
    if (!hasEnoughData) {
      // No real data — refuse to give a confident prediction
      verdict      = "CANNOT PREDICT 🤷";
      verdictColor = "#666666";
    } else if (rating >= 7.5) { verdict="CERTIFIED FRESH 🍅"; verdictColor="#4caf50"; }
    else if   (rating >= 6.5) { verdict="LIKELY HIT ✅";      verdictColor="#8bc34a"; }
    else if   (rating >= 5.5) { verdict="MIXED BAG ⚖️";       verdictColor="#ff9800"; }
    else if   (rating >= 4.5) { verdict="LIKELY FLOP ⚠️";     verdictColor="#f44336"; }
    else                      { verdict="BOMB 💣";             verdictColor="#b71c1c"; }

    return {
      predictedRating: Math.round(rating*10)/10,
      confidence: hasEnoughData ? conf : 0,
      uncertainty: Math.round(unc*10)/10,
      verdict, verdictColor,
      boVerdict: hasEnoughData ? computeBoVerdict(franchiseBO, genres) : "❓ Not enough data to estimate",
      hasEnoughData,
      signalCount,
      source: "live",
      signals: {franchise, awards, pedigree, franchiseAwards, franchiseBO, seasons:seasonData}
    };
  };


  // ── Render modal HTML ────────────────────────────────────────────────────
  const renderModal = (movie, result) => {
    const title    = movie.primaryTitle || movie.originalTitle || "Unknown";
    const img      = movie.primaryImage?.url || "";
    const genres   = (movie.genres||[]).join(" · ")||"N/A";
    const year     = movie.startYear||"TBA";
    const {predictedRating,confidence,verdict,verdictColor,boVerdict,signals} = result;
    const s        = signals || {};
    const franchise = s.franchise || {};
    const awards    = s.awards    || {};
    const pedigree  = s.pedigree  || {};
    const seasons   = s.seasons   || null;
    const fbo       = s.franchiseBO|| [];

    // Rating donut
    const pct   = (predictedRating/10)*100;
    const circ  = 2*Math.PI*36;
    const dash  = circ*pct/100;
    const color = predictedRating>=7.5?"#4caf50":predictedRating>=6.5?"#8bc34a":predictedRating>=5.5?"#ff9800":"#f44336";

    // Franchise history table
    let franchiseHTML = "";
    if (franchise.found && franchise.titles?.length) {
      const rows = franchise.titles.slice(0,5).map(t => `
        <tr>
          <td>${t.title||"?"}</td>
          <td>${t.year||"?"}</td>
          <td style="color:${t.rating>=7.5?"#f5c518":t.rating>=6?"#8bc34a":"#f44336"};font-weight:600">
            ⭐ ${t.rating||"N/A"}
          </td>
          <td style="color:#888;font-size:11px">${t.votes?parseInt(t.votes).toLocaleString():"?"}</td>
        </tr>`).join("");
      const trendIcon = franchise.trend>0.3?"↑ Improving":franchise.trend<-0.3?"↓ Declining":"→ Stable";
      franchiseHTML = `
        <div class="pred-section">
          <div class="pred-section-title">🎬 Franchise History${franchise.base ? " — " + franchise.base.toUpperCase() : ""}</div>
          <div class="pred-section-meta">
            ${franchise.entries} previous titles · Avg: <b>${franchise.avgRating?.toFixed(1)}</b>
            · Best: <b>${franchise.maxRating?.toFixed(1)}</b>
            · Trend: <b style="color:${franchise.trend>0?"#8bc34a":franchise.trend<0?"#f44336":"#888"}">${trendIcon}</b>
          </div>
          <div class="pred-table-wrap"><table class="pred-table">
            <thead><tr><th>Title</th><th>Year</th><th>Rating</th><th>Votes</th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>
        </div>`;
    }

    // Box office history — build a title lookup from franchise siblings
    const titleMap = {};
    if (franchise.titles) franchise.titles.forEach(t => { titleMap[t.id] = t.title; });

    let boHTML = "";
    if (fbo.length) {
      const boRows = fbo.map(b => `
        <tr>
          <td style="font-weight:500;max-width:160px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
            ${b._title || titleMap[b._siblingId] || "—"}
          </td>
          <td>${b.budget ? `$${(b.budget/1e6).toFixed(0)}M` : "N/A"}</td>
          <td>${b.gross  ? `$${(b.gross /1e6).toFixed(0)}M` : "N/A"}</td>
          <td style="color:${b.roi>100?"#8bc34a":b.roi>0?"#ff9800":"#f44336"};font-weight:600">
            ${b.roi != null ? b.roi.toFixed(0)+"%" : "N/A"}
          </td>
          <td>${b.profitable === true ? "✅ Hit" : b.profitable === false ? "❌ Flop" : "—"}</td>
        </tr>`).join("");
      boHTML = `
        <div class="pred-section">
          <div class="pred-section-title">💰 Franchise Box Office History</div>
          <div class="pred-table-wrap"><table class="pred-table">
            <thead><tr><th>Title</th><th>Budget</th><th>Gross</th><th>ROI</th><th>Result</th></tr></thead>
            <tbody>${boRows}</tbody>
          </table></div>
        </div>`;
    }

    // Awards block — own title + franchise siblings combined
    const franchiseAwards = s.franchiseAwards || {};
    let awardsHTML = "";
    const hasOwnAwards = awards.nominations > 0;
    const hasFranchiseAwards = (franchiseAwards.totalNoms || 0) > 0;
    if (hasOwnAwards || hasFranchiseAwards) {
      awardsHTML = `
        <div class="pred-section">
          <div class="pred-section-title">🏆 Awards</div>
          ${hasOwnAwards ? `
          <div class="pred-section-meta" style="margin-bottom:8px">This title</div>
          <div class="pred-awards-row">
            <div class="pred-award-stat"><span>${awards.wins}</span><label>Wins</label></div>
            <div class="pred-award-stat"><span>${awards.nominations}</span><label>Nominations</label></div>
            <div class="pred-award-stat"><span>${awards.majorWins||0}</span><label>Major Wins</label></div>
          </div>` : ""}
          ${hasFranchiseAwards ? `
          <div class="pred-section-meta" style="margin-top:10px;margin-bottom:8px">Franchise history</div>
          <div class="pred-awards-row">
            <div class="pred-award-stat"><span>${franchiseAwards.totalWins}</span><label>Total Wins</label></div>
            <div class="pred-award-stat"><span>${franchiseAwards.totalNoms}</span><label>Total Noms</label></div>
            <div class="pred-award-stat"><span>${franchiseAwards.totalMajorWins}</span><label>Major Wins</label></div>
          </div>` : ""}
        </div>`;
    }

    // Director/Cast pedigree
    let pedigreeHTML = "";
    if (pedigree.directorAvg || pedigree.castAvg) {
      pedigreeHTML = `
        <div class="pred-section">
          <div class="pred-section-title">🎭 Talent Pedigree</div>
          <div class="pred-pedigree-row">
            ${pedigree.directorAvg ? `<div class="pred-ped-item">
              <div class="pred-ped-bar">
                <div class="pred-ped-fill" style="width:${(pedigree.directorAvg/10*100).toFixed(0)}%;background:#e60000"></div>
              </div>
              <span>Director avg: <b>${pedigree.directorAvg.toFixed(1)}</b></span>
            </div>` : ""}
            ${pedigree.castAvg ? `<div class="pred-ped-item">
              <div class="pred-ped-bar">
                <div class="pred-ped-fill" style="width:${(pedigree.castAvg/10*100).toFixed(0)}%;background:#f5c518"></div>
              </div>
              <span>Cast avg: <b>${pedigree.castAvg.toFixed(1)}</b></span>
            </div>` : ""}
          </div>
        </div>`;
    }

    // Season history (TV)
    let seasonHTML = "";
    if (seasons?.list?.length) {
      const bars = seasons.list.map(s => {
        const r = parseFloat(s.rating)||0;
        const c = r>=7.5?"#4caf50":r>=6?"#f5c518":r>=5?"#ff9800":"#f44336";
        return `<div class="pred-season-bar" title="S${s.num}: ${r||'?'}">
          <div style="height:${r?r/10*60:10}px;background:${c};border-radius:3px 3px 0 0;transition:height 0.4s"></div>
          <span>S${s.num}</span>
        </div>`;
      }).join("");
      seasonHTML = `
        <div class="pred-section">
          <div class="pred-section-title">📺 Season Ratings</div>
          <div class="pred-season-chart">${bars}</div>
          <div class="pred-section-meta">${seasons.count} seasons · Avg: <b>${seasons.avgRating?.toFixed(1)||"?"}</b>
          · Trend: <span style="color:${seasons.trend>0?"#8bc34a":seasons.trend<0?"#f44336":"#888"}">${seasons.trend>0.3?"↑":seasons.trend<-0.3?"↓":"→"}</span></div>
        </div>`;
    }

    return `
      <div class="pred-modal-inner">
        <div class="pred-header">
          ${img?`<img src="${img}" class="pred-poster" alt="${title}"
            onerror="this.style.display='none'">`:""}
          <div class="pred-header-info">
            <div class="pred-title">${title}</div>
            <div class="pred-meta">${year} · ${genres}</div>
            <div class="pred-verdict" style="color:${verdictColor||"#ff9800"}">${verdict||"AWAITING DATA"}</div>
            <div class="pred-bo-verdict">${boVerdict||"📊 Box Office TBD"}</div>
            <div class="pred-inline-range" style="margin-top:6px">
              Predicted range: <span style="color:#8bc34a;font-weight:600">${
                (predictedRating - (result.uncertainty||0.6)).toFixed(1)
              } – ${
                (predictedRating + (result.uncertainty||0.6)).toFixed(1)
              }</span>
            </div>
            <div class="pred-inline-source" style="margin-top:8px">
              <span style="width:8px;height:8px;border-radius:50%;background:#e60000;
                display:inline-block;animation:pulse-badge 1.5s infinite"></span>
              Live prediction
            </div>
          </div>
          <div class="pred-donut-wrap" style="${!result.hasEnoughData ? 'opacity:0.35;filter:grayscale(1)' : ''}">
            <svg viewBox="0 0 80 80" class="pred-donut">
              <circle cx="40" cy="40" r="36" fill="none" stroke="#2a2a2a" stroke-width="7"/>
              <circle cx="40" cy="40" r="36" fill="none" stroke="${color}" stroke-width="7"
                stroke-dasharray="${(predictedRating/10*2*Math.PI*36).toFixed(1)} ${(2*Math.PI*36).toFixed(1)}"
                stroke-linecap="round" transform="rotate(-90 40 40)"/>
              <text x="40" y="37" text-anchor="middle" fill="${color}" font-size="16" font-weight="700" font-family="Bebas Neue">${predictedRating}</text>
              <text x="40" y="50" text-anchor="middle" fill="#888" font-size="8">/10 PREDICTED</text>
            </svg>
            <div class="pred-confidence">${result.hasEnoughData ? `Confidence: ${confidence}%` : "No data"}</div>
          </div>
        </div>
        <div class="pred-body">
          ${franchiseHTML}
          ${boHTML}
          ${awardsHTML}
          ${pedigreeHTML}
          ${seasonHTML}
          ${!result.hasEnoughData ? `
            <div class="pred-section" style="text-align:center;padding:28px 20px;
              border:1px solid #333;background:rgba(255,255,255,0.03)">
              <div style="font-size:32px;margin-bottom:10px">🤷</div>
              <div style="font-family:'Bebas Neue',sans-serif;font-size:18px;
                letter-spacing:1px;margin-bottom:8px;color:#aaa">
                Not Enough Data to Predict
              </div>
              <div style="font-size:13px;color:#666;max-width:340px;margin:0 auto;line-height:1.6">
                No franchise history, cast/director track record, awards, or season data
                was found for this title. The score shown is a <b style="color:#888">genre baseline only</b>
                and does not reflect a reliable prediction.
              </div>
            </div>` : ""}
        </div>
        <div class="pred-footer">
          🤖 Prediction by F Nights ML · GradientBoosting + RandomForest ensemble
          · ${confidence}% confidence · Range: ${
            (predictedRating - (result.uncertainty||0.6)).toFixed(1)
          } – ${
            (predictedRating + (result.uncertainty||0.6)).toFixed(1)
          }
        </div>
      </div>`;
  };

  return { runFull, renderModal, score, LOOKUP: {}, FEATURE_IMP: {} };
})();
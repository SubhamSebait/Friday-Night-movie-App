"""
data_collector.py — F Nights ML Pipeline
Fetches: upcoming titles, franchise history, box office, awards, cast/director pedigree
Uses: https://api.imdbapi.dev
"""

import asyncio
import aiohttp
import json
import time
import re
from typing import Optional


API_BASE = "https://api.imdbapi.dev"
HEADERS  = {"User-Agent": "FNights-ML/1.0", "Accept": "application/json"}


# ─── Low-level fetch ──────────────────────────────────────────────────────────

async def fetch(session: aiohttp.ClientSession, url: str, retries=2) -> Optional[dict]:
    for attempt in range(retries):
        try:
            async with session.get(url, headers=HEADERS, timeout=aiohttp.ClientTimeout(total=12)) as r:
                if r.status == 200:
                    return await r.json(content_type=None)
                elif r.status == 429:
                    await asyncio.sleep(2 ** attempt)
        except Exception as e:
            if attempt < retries - 1:
                await asyncio.sleep(1)
    return None


# ─── Upcoming titles (filter by release year ≥ current year, low vote count) ──

async def fetch_upcoming(session: aiohttp.ClientSession) -> list[dict]:
    """
    Fetches films/series that are recent or upcoming:
    - Low vote count  → not yet widely seen
    - High start year → recently released or announced
    """
    from datetime import datetime
    current_year = datetime.now().year

    results = await asyncio.gather(
        fetch(session, f"{API_BASE}/titles?type=movie&limit=50"),
        fetch(session, f"{API_BASE}/titles?type=tvSeries&limit=30"),
        fetch(session, f"{API_BASE}/search/titles?query={current_year}&limit=40"),
        fetch(session, f"{API_BASE}/search/titles?query={current_year+1}&limit=20"),
    )

    seen, titles = set(), []
    for r in results:
        if not r:
            continue
        items = r.get("titles", r) if isinstance(r, dict) else r
        if not isinstance(items, list):
            continue
        for t in items:
            tid = t.get("id")
            if not tid or tid in seen:
                continue
            seen.add(tid)
            year = t.get("startYear", 0)
            votes = t.get("rating", {}).get("voteCount", 0) or 0
            # "Upcoming" heuristic: year >= current-1 OR very low votes
            if year >= current_year - 1 or votes < 5000:
                titles.append(t)

    # Sort by year desc, then by fewest votes (most "upcoming")
    titles.sort(key=lambda x: (-(x.get("startYear") or 0), x.get("rating", {}).get("voteCount") or 9999999))
    return titles[:60]


# ─── Franchise history ────────────────────────────────────────────────────────

def extract_franchise_name(title: str) -> str:
    """
    'Spider-Man: No Way Home'  → 'Spider-Man'
    'Fast & Furious 9'         → 'Fast'
    'The Dark Knight Rises'    → 'Dark Knight'
    """
    title = re.sub(r"\(.*?\)|\[.*?\]", "", title).strip()
    # Remove subtitles after colon/dash
    base = re.split(r"[:\-–—|]", title)[0].strip()
    # Remove trailing numbers
    base = re.sub(r"\s+\d+$", "", base).strip()
    # Remove common articles
    base = re.sub(r"^(The|A|An)\s+", "", base, flags=re.IGNORECASE).strip()
    words = base.split()
    return " ".join(words[:3]) if len(words) > 3 else base


def strict_franchise_match(candidate_title: str, franchise_key: str) -> bool:
    """
    Returns True ONLY if every word in franchise_key (>=3 chars) appears
    as a whole word in the candidate title. Case-insensitive.
    e.g. franchise_key="affinity", candidate="Avengers Infinity War" → False
         franchise_key="affinity", candidate="Affinity 2"            → True
         franchise_key="spider man", candidate="Spider-Man Homecoming" → True
    """
    import re as _re
    def norm(s):
        s = _re.sub(r'[^a-z0-9 ]', ' ', s.lower())
        return _re.sub(r' +', ' ', s).strip()
    cn = norm(candidate_title)
    words = [w for w in norm(franchise_key).split() if len(w) >= 3]
    if not words:
        return False
    for w in words:
        pattern = r'(^|\s)' + _re.escape(w) + r'(\s|$)'
        if not _re.search(pattern, cn):
            return False
    return True


async def fetch_franchise_history(session, title: str, current_id: str, movie_year: int = None) -> dict:
    franchise = extract_franchise_name(title)
    if len(franchise) < 3:
        return {"found": False, "franchise": franchise}

    data = await fetch(session, f"{API_BASE}/search/titles?query={franchise}&limit=25")
    if not data:
        return {"found": False, "franchise": franchise}

    items = data.get("titles", data) if isinstance(data, dict) else data
    if not isinstance(items, list):
        return {"found": False, "franchise": franchise}

    from datetime import datetime
    anchor_year = movie_year if movie_year else datetime.now().year
    year_cutoff = anchor_year - 15  # exclude titles older than 15 years from the target movie

    siblings = [
        t for t in items
        if t.get("id") != current_id
        and t.get("rating", {}).get("aggregateRating")
        and t.get("rating", {}).get("voteCount", 0) >= 5000          # raised from 500 → 5000
        and (t.get("startYear") or 0) >= year_cutoff                  # within 15 years of target
        and strict_franchise_match(
            t.get("primaryTitle") or t.get("originalTitle") or "",
            franchise
        )
    ]

    if not siblings:
        return {"found": False, "franchise": franchise}

    ratings    = [float(s["rating"]["aggregateRating"]) for s in siblings]
    votes      = [int(s["rating"].get("voteCount", 0)) for s in siblings]
    years      = sorted([s.get("startYear", 0) for s in siblings if s.get("startYear")])
    trend      = (ratings[-1] - ratings[0]) if len(ratings) >= 2 else 0.0
    vote_trend = (votes[-1] - votes[0]) if len(votes) >= 2 else 0.0

    return {
        "found":          True,
        "franchise":      franchise,
        "entry_count":    len(siblings),
        "avg_rating":     sum(ratings) / len(ratings),
        "max_rating":     max(ratings),
        "min_rating":     min(ratings),
        "latest_rating":  ratings[-1],
        "rating_trend":   trend,
        "avg_votes":      sum(votes) / len(votes),
        "vote_trend":     vote_trend,
        "years":          years,
        "entries":        [
            {
                "id":     s.get("id"),
                "title":  s.get("primaryTitle", ""),
                "year":   s.get("startYear"),
                "rating": s["rating"]["aggregateRating"],
                "votes":  s["rating"].get("voteCount", 0),
            }
            for s in siblings
        ],
    }


# ─── Box office ───────────────────────────────────────────────────────────────

async def fetch_box_office(session, title_id: str) -> dict:
    data = await fetch(session, f"{API_BASE}/titles/{title_id}/boxOffice")
    if not data:
        return {"found": False}

    def get_amount(d):
        if not d:
            return None
        v = d.get("amount") or d.get("value")
        try:
            return float(v) if v else None
        except (TypeError, ValueError):
            return None

    budget = get_amount(data.get("budget") or data.get("productionBudget"))
    gross  = get_amount(
        data.get("worldwideGross")
        or data.get("cumulativeWorldwideGross")
        or data.get("grossUsaAndCanada")
    )
    opening = get_amount(data.get("openingWeekendGross") or data.get("openingWeekend"))

    if not budget and not gross:
        return {"found": False}

    roi = ((gross - budget) / budget * 100) if budget and gross else None
    profitable = (gross > budget * 1.4) if budget and gross else None

    return {
        "found":      True,
        "budget":     budget,
        "gross":      gross,
        "opening":    opening,
        "roi":        roi,
        "profitable": profitable,
    }


# ─── Awards ───────────────────────────────────────────────────────────────────

MAJOR_AWARDS = {"oscar", "academy award", "golden globe", "bafta",
                "cannes", "emmy", "sag award", "critic", "screen actor"}

async def fetch_awards(session, title_id: str) -> dict:
    data = await fetch(session, f"{API_BASE}/titles/{title_id}/awardNominations")
    if not data:
        return {"wins": 0, "nominations": 0, "major_wins": 0, "win_ratio": 0.0}

    items = data.get("awardNominations", data) if isinstance(data, dict) else data
    if not isinstance(items, list):
        return {"wins": 0, "nominations": 0, "major_wins": 0, "win_ratio": 0.0}

    wins, major_wins = 0, 0
    for a in items:
        won = a.get("isWinner") or a.get("won")
        if won:
            wins += 1
            ev = (a.get("event", {}).get("name", "") or "").lower()
            if any(k in ev for k in MAJOR_AWARDS):
                major_wins += 1

    noms = len(items)
    return {
        "wins":        wins,
        "nominations": noms,
        "major_wins":  major_wins,
        "win_ratio":   wins / noms if noms else 0.0,
    }


# ─── Cast & director pedigree ─────────────────────────────────────────────────

async def fetch_credits(session, title_id: str) -> dict:
    data = await fetch(session, f"{API_BASE}/titles/{title_id}/credits")
    if not data:
        return {"directors": [], "actors": []}

    credits = data.get("credits", data) if isinstance(data, dict) else data
    if not isinstance(credits, list):
        return {"directors": [], "actors": []}

    directors, actors = [], []
    for c in credits:
        cat = (c.get("category") or "").lower()
        pid = (c.get("name") or {}).get("id") or c.get("id")
        if not pid:
            continue
        if "director" in cat:
            directors.append(pid)
        elif cat in ("actor", "actress"):
            actors.append(pid)

    return {"directors": directors[:3], "actors": actors[:5]}


async def fetch_person_pedigree(session, person_id: str, anchor_year: int = None) -> Optional[float]:
    """Returns average rating of a person's known-for titles (filtered by recency and vote count)."""
    from datetime import datetime
    year_cutoff = (anchor_year if anchor_year else datetime.now().year) - 15

    data = await fetch(session, f"{API_BASE}/names/{person_id}/knownFor")
    if not data:
        return None
    titles = data.get("titles", data) if isinstance(data, dict) else data
    if not isinstance(titles, list):
        return None
    ratings = [
        float(t["rating"]["aggregateRating"])
        for t in titles
        if t.get("rating", {}).get("aggregateRating")
        and t.get("rating", {}).get("voteCount", 0) >= 5000           # min 5000 votes
        and (t.get("startYear") or 0) >= year_cutoff                   # within 15 years of target
    ]
    return sum(ratings) / len(ratings) if ratings else None


async def fetch_cast_director_pedigree(session, title_id: str, anchor_year: int = None) -> dict:
    credits = await fetch_credits(session, title_id)

    dir_ids   = credits["directors"]
    actor_ids = credits["actors"]

    # Fetch pedigrees in parallel, passing anchor_year for consistent recency filtering
    all_ids  = dir_ids + actor_ids
    pedigree = await asyncio.gather(*[fetch_person_pedigree(session, pid, anchor_year) for pid in all_ids])

    dir_ratings   = [p for p in pedigree[:len(dir_ids)]   if p is not None]
    actor_ratings = [p for p in pedigree[len(dir_ids):]   if p is not None]

    return {
        "director_avg": sum(dir_ratings)   / len(dir_ratings)   if dir_ratings   else None,
        "cast_avg":     sum(actor_ratings) / len(actor_ratings) if actor_ratings else None,
        "directors":    dir_ids,
        "actors":       actor_ids,
    }


# ─── Season analysis (TV series) ─────────────────────────────────────────────

async def fetch_season_data(session, title_id: str) -> dict:
    data = await fetch(session, f"{API_BASE}/titles/{title_id}/seasons")
    if not data:
        return {"found": False}

    seasons = data.get("seasons", data) if isinstance(data, dict) else data
    if not isinstance(seasons, list) or not seasons:
        return {"found": False}

    ratings = [
        float(s["rating"]["aggregateRating"])
        for s in seasons
        if s.get("rating", {}).get("aggregateRating")
    ]
    trend = (ratings[-1] - ratings[0]) if len(ratings) >= 2 else 0.0

    return {
        "found":        True,
        "season_count": len(seasons),
        "avg_rating":   sum(ratings) / len(ratings) if ratings else None,
        "trend":        trend,
        "seasons":      [
            {"num": i+1, "rating": s.get("rating", {}).get("aggregateRating")}
            for i, s in enumerate(seasons)
        ],
    }


# ─── Master collector for one title ──────────────────────────────────────────

async def collect_signals(session, movie: dict) -> dict:
    tid        = movie.get("id", "")
    title      = movie.get("primaryTitle") or movie.get("originalTitle") or ""
    mtype      = movie.get("type", "movie")
    is_tv      = mtype in ("tvSeries", "tvMiniSeries")
    movie_year = movie.get("startYear") or None   # anchor for all 15-year windows

    # All heavy fetches in parallel
    franchise_task  = fetch_franchise_history(session, title, tid, movie_year)
    bo_task         = fetch_box_office(session, tid)
    awards_task     = fetch_awards(session, tid)
    pedigree_task   = fetch_cast_director_pedigree(session, tid, movie_year)
    season_task     = fetch_season_data(session, tid) if is_tv else asyncio.sleep(0)

    franchise, bo, awards, pedigree, season = await asyncio.gather(
        franchise_task, bo_task, awards_task, pedigree_task, season_task
    )

    # Fetch box office for franchise siblings (up to 3)
    franchise_bo_list = []
    if franchise.get("found"):
        sibling_ids = [e["id"] for e in franchise.get("entries", []) if e.get("id")][:3]
        sibling_bo  = await asyncio.gather(*[fetch_box_office(session, sid) for sid in sibling_ids])
        franchise_bo_list = [b for b in sibling_bo if b.get("found")]

    return {
        "id":            tid,
        "title":         title,
        "type":          mtype,
        "year":          movie.get("startYear"),
        "genres":        movie.get("genres", []),
        "current_rating": movie.get("rating", {}).get("aggregateRating"),
        "current_votes":  movie.get("rating", {}).get("voteCount", 0),
        "franchise":     franchise,
        "box_office":    bo,
        "franchise_bo":  franchise_bo_list,
        "awards":        awards,
        "pedigree":      pedigree,
        "season_data":   season if is_tv else {"found": False},
        "is_tv":         is_tv,
    }


# ─── Main runner ──────────────────────────────────────────────────────────────

async def collect_all(limit=30) -> list[dict]:
    async with aiohttp.ClientSession() as session:
        print("📡 Fetching upcoming titles...")
        upcoming = await fetch_upcoming(session)
        upcoming = upcoming[:limit]
        print(f"✅ Found {len(upcoming)} upcoming titles")

        print("🔬 Collecting signals for each title (this takes ~30–60s)...")
        results = []
        for i, movie in enumerate(upcoming):
            title = movie.get("primaryTitle") or "Unknown"
            print(f"  [{i+1}/{len(upcoming)}] {title}...")
            signals = await collect_signals(session, movie)
            results.append(signals)
            await asyncio.sleep(0.3)  # gentle rate limiting

        return results


if __name__ == "__main__":
    data = asyncio.run(collect_all(limit=20))
    with open("/home/claude/fnights_ml/raw_signals.json", "w") as f:
        json.dump(data, f, indent=2)
    print(f"\n✅ Saved {len(data)} titles to raw_signals.json")
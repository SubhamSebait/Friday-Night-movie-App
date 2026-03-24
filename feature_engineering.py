"""
feature_engineering.py — F Nights ML Pipeline
Converts raw API signals → numerical feature vectors for the model.
"""

import numpy as np
import pandas as pd
from typing import Optional

# ─── Genre encoding ───────────────────────────────────────────────────────────

# Historical average IMDb rating by genre (calibrated from large corpus)
GENRE_BASELINE = {
    "Action":       6.3,  "Adventure":    6.5,  "Animation":    6.9,
    "Biography":    7.2,  "Comedy":       6.0,  "Crime":        7.1,
    "Documentary":  7.3,  "Drama":        6.8,  "Family":       6.5,
    "Fantasy":      6.6,  "History":      7.0,  "Horror":       5.8,
    "Music":        6.7,  "Musical":      6.6,  "Mystery":      6.9,
    "Romance":      6.2,  "Sci-Fi":       6.7,  "Sport":        7.0,
    "Thriller":     6.6,  "War":          7.3,  "Western":      6.8,
}

# Genre "bankability" multiplier for box office (relative to baseline)
GENRE_BO_MULT = {
    "Action":      1.35,  "Adventure":   1.30,  "Animation":   1.20,
    "Comedy":      0.90,  "Drama":       0.80,  "Horror":      1.10,
    "Sci-Fi":      1.25,  "Fantasy":     1.20,  "Family":      1.15,
    "Thriller":    0.95,  "Mystery":     0.85,  "Biography":   0.75,
    "Documentary": 0.55,  "Crime":       0.90,  "Romance":     0.80,
}

ALL_GENRES = sorted(GENRE_BASELINE.keys())


def genre_features(genres: list) -> dict:
    avg_baseline = np.mean([GENRE_BASELINE.get(g, 6.5) for g in genres]) if genres else 6.5
    max_bo_mult  = max((GENRE_BO_MULT.get(g, 1.0) for g in genres), default=1.0)
    genre_vec    = {f"genre_{g.lower().replace('-','_')}": int(g in genres) for g in ALL_GENRES}
    return {
        "genre_avg_baseline": avg_baseline,
        "genre_bo_multiplier": max_bo_mult,
        **genre_vec,
    }


# ─── Franchise features ───────────────────────────────────────────────────────

def franchise_features(f: dict) -> dict:
    if not f.get("found"):
        return {
            "franchise_found":      0,
            "franchise_entries":    0,
            "franchise_avg_rating": 6.5,    # neutral fallback
            "franchise_max_rating": 6.5,
            "franchise_trend":      0.0,
            "franchise_vote_avg":   0.0,
            "franchise_vote_trend": 0.0,
            "franchise_is_sequel":  0,
        }
    return {
        "franchise_found":      1,
        "franchise_entries":    min(f.get("entry_count", 0), 20),
        "franchise_avg_rating": f.get("avg_rating", 6.5),
        "franchise_max_rating": f.get("max_rating", 6.5),
        "franchise_trend":      np.clip(f.get("rating_trend", 0.0), -3, 3),
        "franchise_vote_avg":   np.log1p(f.get("avg_votes", 0)),
        "franchise_vote_trend": np.clip(f.get("vote_trend", 0.0) / 1e5, -5, 5),
        "franchise_is_sequel":  int(f.get("entry_count", 0) > 0),
    }


# ─── Box office features ──────────────────────────────────────────────────────

def bo_features(bo: dict, franchise_bos: list) -> dict:
    # Current title's own box office (may be blank for truly upcoming)
    self_roi       = None
    self_profitable = 0

    if bo.get("found") and bo.get("budget") and bo.get("gross"):
        self_roi        = np.clip(bo["roi"], -100, 2000)
        self_profitable = int(bo.get("profitable", False))

    # Franchise box office history
    fbo_rois  = [b["roi"] for b in franchise_bos if b.get("roi") is not None]
    fbo_hits  = [int(b.get("profitable", False)) for b in franchise_bos]

    avg_franchise_roi  = np.mean(fbo_rois) if fbo_rois else None
    franchise_hit_rate = np.mean(fbo_hits) if fbo_hits else 0.5  # neutral default

    return {
        "self_roi":              self_roi if self_roi is not None else 0.0,
        "self_has_bo":           int(bo.get("found", False)),
        "self_profitable":       self_profitable,
        "franchise_avg_roi":     np.clip(avg_franchise_roi, -100, 2000) if avg_franchise_roi is not None else 0.0,
        "franchise_hit_rate":    franchise_hit_rate,
        "franchise_has_bo":      int(len(fbo_rois) > 0),
        "franchise_bo_entries":  len(fbo_rois),
    }


# ─── Awards features ──────────────────────────────────────────────────────────

def awards_features(a: dict) -> dict:
    wins       = a.get("wins", 0)
    noms       = a.get("nominations", 0)
    major_wins = a.get("major_wins", 0)
    win_ratio  = a.get("win_ratio", 0.0)

    # Qualitative tier
    if major_wins >= 3:
        award_tier = 4   # Elite
    elif major_wins >= 1:
        award_tier = 3   # Major winner
    elif wins >= 5:
        award_tier = 2   # Well-awarded
    elif noms >= 3:
        award_tier = 1   # Nominated
    else:
        award_tier = 0   # Unknown

    return {
        "award_wins":       min(wins, 50),
        "award_nominations": min(noms, 100),
        "award_major_wins": min(major_wins, 10),
        "award_win_ratio":  win_ratio,
        "award_tier":       award_tier,
    }


# ─── Pedigree features ────────────────────────────────────────────────────────

def pedigree_features(p: dict) -> dict:
    dir_avg   = p.get("director_avg")
    cast_avg  = p.get("cast_avg")

    # Weights: director slightly more predictive than cast
    combined = None
    if dir_avg and cast_avg:
        combined = 0.55 * dir_avg + 0.45 * cast_avg
    elif dir_avg:
        combined = dir_avg
    elif cast_avg:
        combined = cast_avg

    return {
        "director_avg_rating": dir_avg   if dir_avg  is not None else 6.5,
        "cast_avg_rating":     cast_avg  if cast_avg is not None else 6.5,
        "talent_combined":     combined  if combined is not None else 6.5,
        "has_director_data":   int(dir_avg is not None),
        "has_cast_data":       int(cast_avg is not None),
    }


# ─── Season features (TV only) ────────────────────────────────────────────────

def season_features(s: dict, is_tv: bool) -> dict:
    if not is_tv or not s.get("found"):
        return {
            "is_tv":             int(is_tv),
            "season_count":      0,
            "season_avg_rating": 6.5,
            "season_trend":      0.0,
            "has_season_data":   0,
        }
    return {
        "is_tv":             1,
        "season_count":      min(s.get("season_count", 0), 20),
        "season_avg_rating": s.get("avg_rating") or 6.5,
        "season_trend":      np.clip(s.get("trend", 0.0), -3, 3),
        "has_season_data":   1,
    }


# ─── Meta features ────────────────────────────────────────────────────────────

def meta_features(raw: dict) -> dict:
    year         = raw.get("year") or 2025
    current_year = 2025
    age          = current_year - year

    return {
        "release_year":     year,
        "years_since":      np.clip(age, 0, 50),
        "is_upcoming":      int(age <= 0),
        "current_votes":    np.log1p(raw.get("current_votes") or 0),
        "has_own_rating":   int(raw.get("current_rating") is not None),
    }


# ─── Master feature builder ───────────────────────────────────────────────────

def build_features(raw: dict) -> dict:
    feats = {}
    feats.update(meta_features(raw))
    feats.update(genre_features(raw.get("genres", [])))
    feats.update(franchise_features(raw.get("franchise", {})))
    feats.update(bo_features(raw.get("box_office", {}), raw.get("franchise_bo", [])))
    feats.update(awards_features(raw.get("awards", {})))
    feats.update(pedigree_features(raw.get("pedigree", {})))
    feats.update(season_features(raw.get("season_data", {}), raw.get("is_tv", False)))
    return feats


def build_feature_matrix(raw_list: list) -> pd.DataFrame:
    rows = [build_features(r) for r in raw_list]
    df   = pd.DataFrame(rows)
    # Fill any remaining NaNs with column median
    df.fillna(df.median(numeric_only=True), inplace=True)
    return df


# ─── Target variable engineering ─────────────────────────────────────────────

def compute_target(raw: dict) -> Optional[float]:
    """
    Returns actual IMDb rating if available and trustworthy (>500 votes).
    Returns None if not enough data (will be excluded from training).
    """
    rating = raw.get("current_rating")
    votes  = raw.get("current_votes") or 0
    if rating and votes > 500:
        return float(rating)
    # If no own rating but franchise data exists, use franchise avg as proxy target
    f = raw.get("franchise", {})
    if f.get("found") and f.get("avg_rating"):
        return float(f["avg_rating"])
    return None


def compute_targets(raw_list: list) -> np.ndarray:
    return np.array([compute_target(r) for r in raw_list], dtype=object)


# ─── Feature importance labels (for display) ─────────────────────────────────

FEATURE_LABELS = {
    "franchise_avg_rating":  "Franchise Avg Rating",
    "talent_combined":       "Cast & Director Quality",
    "genre_avg_baseline":    "Genre Historical Avg",
    "award_tier":            "Awards Pedigree",
    "franchise_hit_rate":    "Franchise Box Office Hit Rate",
    "franchise_trend":       "Franchise Rating Trend",
    "season_avg_rating":     "Previous Season Avg",
    "director_avg_rating":   "Director Track Record",
    "cast_avg_rating":       "Cast Track Record",
    "franchise_bo_entries":  "Box Office Data Points",
}

if __name__ == "__main__":
    import json
    with open("/home/claude/fnights_ml/raw_signals.json") as f:
        data = json.load(f)

    df = build_feature_matrix(data)
    print(f"Feature matrix: {df.shape[0]} rows × {df.shape[1]} columns")
    print(df.dtypes.to_string())
    df.to_csv("/home/claude/fnights_ml/features.csv", index=False)
    print("✅ Saved features.csv")
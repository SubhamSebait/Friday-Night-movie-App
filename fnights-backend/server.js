require("dotenv").config();
const express  = require("express");
const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");
const jwt      = require("jsonwebtoken");
const cors     = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

const MONGO_URI = process.env.MONGO_URI || "mongodb://localhost:27017/fnights";
const JWT_SECRET = process.env.JWT_SECRET || "fnights_secret_change_in_production";
const PORT = process.env.PORT || 4000;

// ── Connect MongoDB ────────────────────────────────────────────────────────
mongoose.connect(MONGO_URI)
  .then(() => console.log("✅ MongoDB connected"))
  .catch(err => { console.error("❌ MongoDB error:", err); process.exit(1); });

// ── Schemas ────────────────────────────────────────────────────────────────
const userSchema = new mongoose.Schema({
  email:    { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, minlength: 6 },
  name:     { type: String, default: "" },
  createdAt:{ type: Date, default: Date.now },
});

// Hash password before save
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

const User = mongoose.model("User", userSchema);

const watchlistItemSchema = new mongoose.Schema({
  userId:       { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  imdbId:       { type: String, required: true },
  primaryTitle: { type: String, default: "" },
  posterUrl:    { type: String, default: "" },
  genres:       { type: [String], default: [] },
  rating:       { type: Number, default: 0 },
  startYear:    { type: String, default: "" },
  type:         { type: String, default: "" },
  addedAt:      { type: Date, default: Date.now },
});
watchlistItemSchema.index({ userId: 1, imdbId: 1 }, { unique: true });

const WatchlistItem = mongoose.model("WatchlistItem", watchlistItemSchema);

// ── Auth Middleware ────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "No token provided" });
  }
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    req.userId = payload.userId;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

// ── Helper ─────────────────────────────────────────────────────────────────
const signToken = (userId) =>
  jwt.sign({ userId }, JWT_SECRET, { expiresIn: "7d" });

// ── Auth Routes ────────────────────────────────────────────────────────────
// POST /auth/register
app.post("/auth/register", async (req, res) => {
  try {
    const { email, password, name } = req.body;
    if (!email || !password) return res.status(400).json({ error: "Email and password required" });
    if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });

    const exists = await User.findOne({ email: email.toLowerCase() });
    if (exists) return res.status(409).json({ error: "Email already registered" });

    const user = await User.create({ email, password, name: name || "" });
    const token = signToken(user._id);
    res.status(201).json({ token, user: { id: user._id, email: user.email, name: user.name } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/login
app.post("/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: "Email and password required" });

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) return res.status(401).json({ error: "Invalid credentials" });

    const valid = await user.comparePassword(password);
    if (!valid) return res.status(401).json({ error: "Invalid credentials" });

    const token = signToken(user._id);
    res.json({ token, user: { id: user._id, email: user.email, name: user.name } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /auth/me
app.get("/auth/me", authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("-password");
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ user: { id: user._id, email: user.email, name: user.name } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Watchlist Routes ───────────────────────────────────────────────────────
// GET /watchlist — get user's watchlist
app.get("/watchlist", authMiddleware, async (req, res) => {
  try {
    const { sort = "addedAt", order = "desc", genre } = req.query;

    const query = { userId: req.userId };
    if (genre) query.genres = genre;

    const sortOrder = order === "asc" ? 1 : -1;
    const allowedSorts = ["addedAt", "rating", "primaryTitle", "startYear"];
    const sortField = allowedSorts.includes(sort) ? sort : "addedAt";

    const items = await WatchlistItem.find(query).sort({ [sortField]: sortOrder });
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /watchlist — add item
app.post("/watchlist", authMiddleware, async (req, res) => {
  try {
    const { id, primaryTitle, primaryImage, genres, rating, startYear, type } = req.body;
    if (!id) return res.status(400).json({ error: "imdbId required" });

    const existing = await WatchlistItem.findOne({ userId: req.userId, imdbId: id });
    if (existing) return res.status(409).json({ error: "Already in watchlist" });

    const item = await WatchlistItem.create({
      userId:       req.userId,
      imdbId:       id,
      primaryTitle: primaryTitle || "",
      posterUrl:    primaryImage?.url || "",
      genres:       genres || [],
      rating:       rating?.aggregateRating || 0,
      startYear:    startYear || "",
      type:         type || "",
    });

    res.status(201).json({ item });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: "Already in watchlist" });
    res.status(500).json({ error: err.message });
  }
});

// DELETE /watchlist/:imdbId — remove item
app.delete("/watchlist/:imdbId", authMiddleware, async (req, res) => {
  try {
    const result = await WatchlistItem.findOneAndDelete({
      userId: req.userId,
      imdbId: req.params.imdbId,
    });
    if (!result) return res.status(404).json({ error: "Item not found in watchlist" });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /watchlist/check/:imdbId — check if item is in watchlist
app.get("/watchlist/check/:imdbId", authMiddleware, async (req, res) => {
  try {
    const item = await WatchlistItem.findOne({
      userId: req.userId,
      imdbId: req.params.imdbId,
    });
    res.json({ inWatchlist: !!item });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /watchlist/genres — get all unique genres in user's watchlist
app.get("/watchlist/genres", authMiddleware, async (req, res) => {
  try {
    const items = await WatchlistItem.find({ userId: req.userId }).select("genres");
    const allGenres = [...new Set(items.flatMap(i => i.genres))].sort();
    res.json({ genres: allGenres });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => console.log(`🚀 F Nights API running on http://localhost:${PORT}`));
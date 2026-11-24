// routes/transactions.js — create, read, update, delete transactions (per user).

const express = require("express");
const crypto = require("crypto");
const store = require("../store");
const requireAuth = require("../middleware/requireAuth");

const router = express.Router();
router.use(requireAuth); // every route below needs a logged-in user

const { allowedFor } = require("../categories"); // built-in + this user's own categories

// True only for a real calendar date written as YYYY-MM-DD.
// (Date.parse alone is not enough: it accepts "2026-02-30" and quietly turns it into March 2.)
function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [y, m, d] = text.split("-").map(Number);
  if (y < 2000 || y > 2100) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// Check the input. Returns { error } or { value } with clean data.
function clean(body, user) {
  const b = body || {};
  const date = typeof b.date === "string" ? b.date : "";
  const note = typeof b.note === "string" ? b.note.trim() : "";

  // Work out the amount in whole cents (money is stored as cents to avoid rounding errors).
  // Text must look like 12 or 12.5 or 12.50 (no letters, no "1e3").
  let cents = NaN;
  if (typeof b.amount === "number" && Number.isFinite(b.amount)) {
    cents = Math.round(b.amount * 100);
  } else if (typeof b.amount === "string" && /^\d{1,7}(\.\d{1,2})?$/.test(b.amount.trim())) {
    cents = Math.round(Number(b.amount.trim()) * 100);
  }

  if (b.type !== "income" && b.type !== "expense") return { error: "Choose income or expense." };
  if (!Number.isInteger(cents) || cents < 1 || cents > 100000000) {
    return { error: "Amount must be between 0.01 and 1,000,000 (up to 2 decimals)." };
  }
  if (!allowedFor(user, b.type).includes(b.category)) return { error: "Choose a valid category." };
  if (!isRealDate(date)) return { error: "Enter a valid date." };
  if (note.length > 100) return { error: "Note must be 100 characters or less." };

  return { value: { type: b.type, cents, category: b.category, date, note } };
}

// The logged-in user's record (needed to know their custom categories).
function currentUser(req) {
  return store.findUserById(req.session.userId);
}

// Turn text into a safe CSV cell: quote it, and stop spreadsheets from running "=formulas".
function csvCell(value) {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

// Express 5 passes errors from async routes to the error handler in server.js by itself,
// so a database problem gives a safe "Something went wrong" instead of a crash.

// GET /api/transactions/export.csv — download this user's transactions as a spreadsheet file.
router.get("/export.csv", async (req, res) => {
  const mine = await store.listTransactions(req.session.userId); // already sorted by date
  const rows = [["Date", "Type", "Category", "Amount", "Note"].map(csvCell).join(",")];
  mine.forEach((t) => {
    rows.push([t.date, t.type, t.category, (t.cents / 100).toFixed(2), t.note].map(csvCell).join(","));
  });
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="budgetwise-transactions.csv"',
  });
  res.send(rows.join("\r\n") + "\r\n");
});

// Every lookup includes userId, so users can never reach each other's records.
router.get("/", async (req, res) => {
  res.json(await store.listTransactions(req.session.userId));
});

router.post("/", async (req, res) => {
  const result = clean(req.body, await currentUser(req));
  if (result.error) return res.status(400).json({ error: result.error });

  const t = await store.createTransaction({ id: crypto.randomUUID(), userId: req.session.userId, ...result.value });
  res.status(201).json(t);
});

router.put("/:id", async (req, res) => {
  const result = clean(req.body, await currentUser(req));
  if (result.error) return res.status(400).json({ error: result.error });

  const t = await store.updateTransaction(req.session.userId, req.params.id, result.value);
  if (!t) return res.status(404).json({ error: "Transaction not found." });
  res.json(t);
});

router.delete("/:id", async (req, res) => {
  const deleted = await store.deleteTransaction(req.session.userId, req.params.id);
  if (!deleted) return res.status(404).json({ error: "Transaction not found." });
  res.json({ message: "Deleted." });
});

module.exports = router;

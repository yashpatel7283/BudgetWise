// store.js — saves and loads users and transactions in a PostgreSQL database.
//
// Why a database? On Vercel the server runs as a short-lived function that can't save
// files, so the old data/*.json files would be lost. A hosted Postgres database (Neon)
// keeps the data safe between requests, restarts and deploys.
//
// Every function here is "async": talking to the database takes time, so the routes
// use "await store.something(...)" and wait for the answer.

const { Pool } = require("pg");

// DATABASE_URL comes from .env (on your computer) or from Vercel's settings (online).
// It looks like: postgres://user:password@host/dbname?sslmode=require
if (!process.env.DATABASE_URL) {
  throw new Error("Missing DATABASE_URL. Add your Neon connection string to .env (see the steps).");
}

// A pool keeps a few database connections open and shares them between requests.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5, // a small site doesn't need many connections
});

// Neon closes connections that sit unused. Without this line, that "error" event would
// crash the whole server; with it, the pool just opens a fresh connection next time.
pool.on("error", (err) => console.error("Database connection closed:", err.message));

// ---------- Tables ----------
// Created the first time the server talks to the database. "IF NOT EXISTS" means
// running this again later does nothing.
const SETUP_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    id                TEXT PRIMARY KEY,
    username          TEXT NOT NULL,
    email             TEXT NOT NULL UNIQUE,
    password_hash     TEXT NOT NULL,
    first_name        TEXT NOT NULL DEFAULT '',
    last_name         TEXT NOT NULL DEFAULT '',
    birthday          TEXT NOT NULL DEFAULT '',
    created_at        TEXT NOT NULL,
    colors            JSONB NOT NULL DEFAULT '{}',
    avatar            TEXT,
    custom_categories JSONB NOT NULL DEFAULT '{"expense":[],"income":[]}'
  );
  -- Usernames are unique no matter the capital letters ("Sam" and "sam" are the same).
  CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (LOWER(username));

  CREATE TABLE IF NOT EXISTS transactions (
    id       TEXT PRIMARY KEY,
    user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type     TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    cents    INTEGER NOT NULL CHECK (cents > 0),   -- money in whole cents, like before
    category TEXT NOT NULL,
    date     TEXT NOT NULL,                        -- "YYYY-MM-DD", so text order = date order
    note     TEXT NOT NULL DEFAULT ''
  );
  -- Makes "all transactions of this user" fast.
  CREATE INDEX IF NOT EXISTS transactions_user ON transactions (user_id);

  -- Login sessions (used by connect-pg-simple in server.js). One row per logged-in browser.
  CREATE TABLE IF NOT EXISTS session (
    sid    VARCHAR NOT NULL PRIMARY KEY,
    sess   JSON NOT NULL,
    expire TIMESTAMP(6) NOT NULL
  );
  CREATE INDEX IF NOT EXISTS session_expire ON session (expire);
`;

let ready = null; // the setup only runs once per server start
function setup() {
  if (!ready) {
    ready = pool.query(SETUP_SQL).catch((err) => {
      ready = null; // if it failed (e.g. the database was asleep), try again on the next request
      throw err;
    });
  }
  return ready;
}

// Every query goes through here: make sure the tables exist, then run it.
// The $1, $2 ... placeholders are filled in by the database itself, never by
// gluing text together, so user input can't change the SQL (no SQL injection).
async function query(sql, params) {
  await setup();
  return pool.query(sql, params);
}

// ---------- Users ----------

// The database uses snake_case column names; the rest of the app uses camelCase.
function toUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    firstName: row.first_name,
    lastName: row.last_name,
    birthday: row.birthday,
    createdAt: row.created_at,
    colors: row.colors || {},
    avatar: row.avatar || undefined,
    customCategories: row.custom_categories || { expense: [], income: [] },
  };
}

async function findUserById(id) {
  const result = await query("SELECT * FROM users WHERE id = $1", [id]);
  return toUser(result.rows[0]);
}

// Login accepts an email OR a username (any capitals). `identifier` is already lower-case.
async function findUserByLogin(identifier) {
  const result = await query(
    "SELECT * FROM users WHERE email = $1 OR LOWER(username) = $1 LIMIT 1",
    [identifier]
  );
  return toUser(result.rows[0]);
}

// Which one is taken: "username", "email", or null if both are free.
async function findTaken(username, email) {
  const result = await query(
    "SELECT username, email FROM users WHERE LOWER(username) = LOWER($1) OR email = $2",
    [username, email]
  );
  if (result.rows.some((r) => r.username.toLowerCase() === username.toLowerCase())) return "username";
  if (result.rows.length > 0) return "email";
  return null;
}

// Saves a new user. If two people sign up with the same name at the exact same moment,
// the database's UNIQUE rule stops the second one; we report which part was taken.
async function createUser(user) {
  try {
    await query(
      `INSERT INTO users (id, username, email, password_hash, first_name, last_name, birthday, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [user.id, user.username, user.email, user.passwordHash,
       user.firstName, user.lastName, user.birthday, user.createdAt]
    );
    return { ok: true };
  } catch (err) {
    if (err.code === "23505") { // Postgres code for "this unique value already exists"
      return { taken: String(err.constraint || "").includes("username") ? "username" : "email" };
    }
    throw err;
  }
}

// Changes some fields of one user. Only the names listed here can be changed.
const USER_COLUMNS = {
  passwordHash: "password_hash",
  firstName: "first_name",
  lastName: "last_name",
  birthday: "birthday",
  colors: "colors",
  avatar: "avatar",
  customCategories: "custom_categories",
};
async function updateUser(id, changes) {
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(USER_COLUMNS)) {
    if (!(key in changes)) continue;
    let value = changes[key];
    if (key === "colors" || key === "customCategories") value = JSON.stringify(value);
    params.push(value === undefined ? null : value);
    sets.push(column + " = $" + params.length);
  }
  if (sets.length === 0) return findUserById(id);
  params.push(id);
  const result = await query(
    "UPDATE users SET " + sets.join(", ") + " WHERE id = $" + params.length + " RETURNING *",
    params
  );
  return toUser(result.rows[0]);
}

// ---------- Transactions ----------
// { id, userId, type, cents, category, date, note }   (money is stored in whole cents)

function toTransaction(row) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    cents: row.cents,
    category: row.category,
    date: row.date,
    note: row.note,
  };
}

// Every transaction query includes the user's id, so nobody can reach someone else's records.
async function listTransactions(userId) {
  const result = await query(
    "SELECT * FROM transactions WHERE user_id = $1 ORDER BY date, id",
    [userId]
  );
  return result.rows.map(toTransaction);
}

async function createTransaction(t) {
  const result = await query(
    `INSERT INTO transactions (id, user_id, type, cents, category, date, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [t.id, t.userId, t.type, t.cents, t.category, t.date, t.note]
  );
  return toTransaction(result.rows[0]);
}

// Returns the updated transaction, or null if it doesn't exist or isn't this user's.
async function updateTransaction(userId, id, v) {
  const result = await query(
    `UPDATE transactions SET type = $3, cents = $4, category = $5, date = $6, note = $7
     WHERE id = $1 AND user_id = $2 RETURNING *`,
    [id, userId, v.type, v.cents, v.category, v.date, v.note]
  );
  return result.rows[0] ? toTransaction(result.rows[0]) : null;
}

// Returns true if something was deleted.
async function deleteTransaction(userId, id) {
  const result = await query("DELETE FROM transactions WHERE id = $1 AND user_id = $2", [id, userId]);
  return result.rowCount > 0;
}

module.exports = {
  pool,
  setup,
  findUserById,
  findUserByLogin,
  findTaken,
  createUser,
  updateUser,
  listTransactions,
  createTransaction,
  updateTransaction,
  deleteTransaction,
};
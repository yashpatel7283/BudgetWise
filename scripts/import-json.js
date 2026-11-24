// scripts/import-json.js — copies your old data/users.json and data/transactions.json
// into the database, once. Run it with:   node scripts/import-json.js
// Accounts or transactions that are already in the database are skipped, so running it twice is safe.

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const store = require("../store");

function readList(name) {
  const file = path.join(__dirname, "..", "data", name);
  if (!fs.existsSync(file)) return [];
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

(async () => {
  const users = readList("users.json");
  const transactions = readList("transactions.json");
  let addedUsers = 0;
  let addedTx = 0;

  for (const u of users) {
    if (await store.findUserById(u.id)) continue; // already imported
    const saved = await store.createUser({
      id: u.id, username: u.username, email: u.email, passwordHash: u.passwordHash,
      firstName: u.firstName || "", lastName: u.lastName || "", birthday: u.birthday || "",
      createdAt: u.createdAt || new Date().toISOString(),
    });
    if (saved.taken) { console.log(`Skipped ${u.username}: ${saved.taken} already used.`); continue; }
    await store.updateUser(u.id, {
      colors: u.colors || {},
      avatar: u.avatar || null,
      customCategories: { expense: [], income: [], ...(u.customCategories || {}) },
    });
    addedUsers++;
  }

  const existing = new Set();
  for (const u of users) (await store.listTransactions(u.id)).forEach((t) => existing.add(t.id));
  for (const t of transactions) {
    if (existing.has(t.id) || !(await store.findUserById(t.userId))) continue;
    await store.createTransaction({ ...t, note: t.note || "" });
    addedTx++;
  }

  console.log(`Imported ${addedUsers} users and ${addedTx} transactions.`);
  await store.pool.end?.();
})().catch((err) => {
  console.error("Import failed:", err.message);
  process.exit(1);
});

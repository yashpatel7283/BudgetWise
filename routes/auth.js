// routes/auth.js — signup, login, logout and "who am I" endpoints.

const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const store = require("../store");
const { DEFAULT_CATEGORIES, allowedFor, cleanCustom } = require("../categories");

const router = express.Router();

// Usernames: 3-20 letters, numbers or underscores (this also blocks tricky characters).
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
// Emails: something@something.something with no spaces.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Names: 1-30 letters (any language), with spaces, apostrophes or hyphens inside, e.g. "Mary-Jane", "O'Neil".
const NAME_PATTERN = /^\p{L}[\p{L} '\-]{0,29}$/u;

// Checks first name, last name and birthday. Returns { value: {...} } or { error: "..." }.
function cleanProfile(body) {
  const firstName = typeof body.firstName === "string" ? body.firstName.trim().replace(/\s+/g, " ") : "";
  const lastName = typeof body.lastName === "string" ? body.lastName.trim().replace(/\s+/g, " ") : "";
  const birthday = typeof body.birthday === "string" ? body.birthday.trim() : "";

  if (firstName === "" || lastName === "" || birthday === "") {
    return { error: "Please fill in your first name, last name and birthday." };
  }
  if (!NAME_PATTERN.test(firstName) || !NAME_PATTERN.test(lastName)) {
    return { error: "Names can be up to 30 letters, with spaces, ' or - inside." };
  }
  // Birthday: a real calendar date (YYYY-MM-DD), not in the future, and at least 13 years ago.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return { error: "Please enter a valid birthday." };
  const [y, m, d] = birthday.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const real = date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  if (!real || y < 1900) return { error: "Please enter a valid birthday." };
  const now = new Date();
  const thirteenYearsAgo = Date.UTC(now.getUTCFullYear() - 13, now.getUTCMonth(), now.getUTCDate());
  if (date.getTime() > thirteenYearsAgo) return { error: "You must be at least 13 to use BudgetWise." };

  return { value: { firstName, lastName, birthday } };
}

// Small helper for the routes below: the logged-in user, or null.
async function findUser(req) {
  return req.session.userId ? store.findUserById(req.session.userId) : null;
}

// POST /api/signup
router.post("/signup", async (req, res, next) => {
  try {
    // 1. Read the input safely. Anything that isn't text becomes "" (so nothing crashes).
    const body = req.body || {};
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    // 2. Validate on the server (the browser's checks can be skipped by an attacker).
    if (username === "" || email === "" || password === "") {
      return res.status(400).json({ error: "Please fill in every field." });
    }
    if (!USERNAME_PATTERN.test(username)) {
      return res.status(400).json({
        error: "Username must be 3-20 characters: letters, numbers or underscores.",
      });
    }
    if (email.length > 100 || !EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters." });
    }
    // bcrypt only uses the first 72 bytes of a password, so we refuse longer ones.
    if (Buffer.byteLength(password) > 72) {
      return res.status(400).json({ error: "Password is too long (72 bytes maximum)." });
    }
    const profile = cleanProfile(body);
    if (profile.error) return res.status(400).json({ error: profile.error });

    // 3. Make sure the username and email aren't already used.
    const TAKEN = {
      username: "That username is already taken.",
      email: "An account with that email already exists.",
    };
    const taken = await store.findTaken(username, email);
    if (taken) return res.status(409).json({ error: TAKEN[taken] });

    // 4. Hash the password (bcrypt is slow on purpose, which makes guessing slow too).
    const passwordHash = await bcrypt.hash(password, 10);

    // 5. Save the new user. Only the HASH is stored, never the real password.
    const newUser = {
      id: crypto.randomUUID(),
      username: username,
      email: email,
      firstName: profile.value.firstName,
      lastName: profile.value.lastName,
      birthday: profile.value.birthday,
      passwordHash: passwordHash,
      createdAt: new Date().toISOString(),
    };
    // The database also refuses a duplicate, in case two people sign up at the same moment.
    const saved = await store.createUser(newUser);
    if (saved.taken) return res.status(409).json({ error: TAKEN[saved.taken] });

    // 6. Log the new user in right away (fresh session id), so signup
    //    takes them straight to the dashboard without a second login step.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.userId = newUser.id;
      res.status(201).json({ message: "Account created.", username: newUser.username });
    });
  } catch (err) {
    next(err); // hand unexpected errors to the error handler in server.js
  }
});


// A fake hash used when the account doesn't exist, so the server takes the same
// time to answer whether or not the account is real (hides which accounts exist).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

// POST /api/login   body: { identifier, password }   (identifier = email OR username)
router.post("/login", async (req, res, next) => {
  try {
    const body = req.body || {};
    const identifier =
      typeof body.identifier === "string" ? body.identifier.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (identifier === "" || password === "") {
      return res.status(400).json({ error: "Please fill in both fields." });
    }

    // Find the account by email or username (case-insensitive).
    const user = await store.findUserByLogin(identifier);

    // Always run a password check, even if no user was found (see DUMMY_HASH above).
    const passwordOk = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

    // One generic message for both cases, so attackers can't tell which part was wrong.
    if (!user || !passwordOk) {
      return res.status(401).json({ error: "Incorrect email/username or password." });
    }

    // Start a fresh session (new session id) and remember who logged in.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.userId = user.id;
      res.json({ message: "Logged in.", username: user.username });
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/logout
router.post("/logout", (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie("budgetwise.sid");
    res.json({ message: "Logged out." });
  });
});

// GET /api/me  — who is logged in right now?
router.get("/me", async (req, res, next) => {
  try {
    const userId = req.session.userId;
    const user = userId ? await store.findUserById(userId) : null;

    if (!user) {
      return res.status(401).json({ error: "Not logged in." });
    }
    const custom = { expense: [], income: [], ...(user.customCategories || {}) };
    res.json({
      username: user.username,
      email: user.email,
      firstName: user.firstName || "",   // older accounts were made before names existed, so these may be empty
      lastName: user.lastName || "",
      birthday: user.birthday || "",
      createdAt: user.createdAt,
      colors: user.colors || {},
      avatar: user.avatar || null,
      defaultCategories: DEFAULT_CATEGORIES,
      customCategories: custom,
      categories: { expense: allowedFor(user, "expense"), income: allowedFor(user, "income") },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/colors   body: { colors: { expense: { Food: "#aabbcc" }, income: { Salary: "#112233" } } }
// Saves this user's chosen slice colours. Only known categories and #rrggbb colours are kept.
router.put("/colors", async (req, res, next) => {
  try {
    const user0 = await findUser(req);
    if (!user0) return res.status(401).json({ error: "Not logged in." });

    const input = req.body && req.body.colors;
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return res.status(400).json({ error: "Send the colours as an object." });
    }

    const clean = { expense: {}, income: {} };
    for (const type of ["expense", "income"]) {
      const group = input[type];
      if (typeof group !== "object" || group === null) continue;
      for (const category of allowedFor(user0, type)) { // only categories this user is allowed to use
        const color = group[category];
        if (typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)) {
          clean[type][category] = color.toLowerCase();
        }
      }
    }

    await store.updateUser(user0.id, { colors: clean }); // only the logged-in user's record
    res.json({ colors: clean });
  } catch (err) {
    next(err);
  }
});


// PUT /api/avatar   body: { avatar: "data:image/jpeg;base64,..." }  or { avatar: null } to remove it.
// The browser shrinks the picture to a small JPEG first; here we check it is really that.
const AVATAR_PATTERN = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+\/]+={0,2}$/;
router.put("/avatar", async (req, res, next) => {
  try {
    const user = await findUser(req);
    if (!user) return res.status(401).json({ error: "Not logged in." });

    const avatar = req.body ? req.body.avatar : undefined;
    if (avatar !== null && !(typeof avatar === "string" && avatar.length <= 60000 && AVATAR_PATTERN.test(avatar))) {
      return res.status(400).json({ error: "Please choose a JPG or PNG picture." });
    }
    await store.updateUser(user.id, { avatar: avatar }); // null removes the picture
    res.json({ avatar: avatar });
  } catch (err) {
    next(err);
  }
});

// PUT /api/profile   body: { firstName, lastName, birthday }
// Lets a user add or change their name and birthday (older accounts don't have them yet).
router.put("/profile", async (req, res, next) => {
  try {
    const user = await findUser(req);
    if (!user) return res.status(401).json({ error: "Not logged in." });

    const profile = cleanProfile(req.body || {});
    if (profile.error) return res.status(400).json({ error: profile.error });

    await store.updateUser(user.id, profile.value); // firstName, lastName and birthday
    res.json(profile.value);
  } catch (err) {
    next(err);
  }
});

// PUT /api/password   body: { currentPassword, newPassword }
router.put("/password", async (req, res, next) => {
  try {
    const user = await findUser(req);
    if (!user) return res.status(401).json({ error: "Not logged in." });

    const body = req.body || {};
    const current = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const next_ = typeof body.newPassword === "string" ? body.newPassword : "";

    if (current === "" || next_ === "") return res.status(400).json({ error: "Please fill in both fields." });
    if (next_.length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });
    if (Buffer.byteLength(next_) > 72) return res.status(400).json({ error: "Password is too long (72 bytes maximum)." });
    if (!(await bcrypt.compare(current, user.passwordHash))) {
      return res.status(403).json({ error: "Your current password is not correct." });
    }

    const hash = await bcrypt.hash(next_, 10);
    await store.updateUser(user.id, { passwordHash: hash }); // only this one column changes
    res.json({ message: "Password changed." });
  } catch (err) {
    next(err);
  }
});

// PUT /api/categories   body: { custom: { expense: ["Pets"], income: ["Freelance"] } }
// Replaces this user's custom categories. The built-in ones can't be changed here.
router.put("/categories", async (req, res, next) => {
  try {
    const user = await findUser(req);
    if (!user) return res.status(401).json({ error: "Not logged in." });

    const result = cleanCustom(req.body && req.body.custom);
    if (result.error) return res.status(400).json({ error: result.error });

    user.customCategories = result.value;
    await store.updateUser(user.id, { customCategories: result.value });
    res.json({
      customCategories: result.value,
      categories: { expense: allowedFor(user, "expense"), income: allowedFor(user, "income") },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

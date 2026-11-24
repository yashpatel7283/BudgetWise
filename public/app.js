// app.js — dashboard logic: load, add, edit, delete, filter, totals.

// Categories for each type: the built-in ones plus the user's own. Filled in from /api/me when the page starts.
let CATEGORIES = { expense: [], income: [] };
let transactions = [];
let editingId = null;

const $ = (id) => document.getElementById(id);
// Every page has only some of these elements, so write text only where the element exists.
const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
const money = (cents) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "CAD" }).format(cents / 100);

// Talk to the server. If we're not logged in any more, go to the login page.
async function api(method, url, data) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (res.status === 401) window.location.href = "/login.html";
  let body = {};
  try { body = await res.json(); } catch (e) { /* no JSON body */ }
  return { ok: res.ok, body };
}

// Fill the form's Category dropdown with the categories for the chosen type.
function fillFormCategories(keep) {
  if (!$("tx-type")) return; // this page has no add form
  const list = CATEGORIES[$("tx-type").value].slice();
  if (keep && !list.includes(keep)) list.push(keep); // an old transaction with a category that no longer exists
  fillSelect($("tx-category"), list);
  if (keep) $("tx-category").value = keep;
}

// Fill the filter's Category dropdown: expense list, income list, or both (without repeats).
function fillFilterCategories() {
  if (!$("filter-type")) return; // only the Transactions page has filters
  const type = $("filter-type").value;
  const list = type === "all"
    ? [...new Set([...CATEGORIES.expense, ...CATEGORIES.income])]
    : CATEGORIES[type];
  const before = $("filter-category").value;
  fillSelect($("filter-category"), list, "All categories");
  $("filter-category").value = list.includes(before) ? before : "all";
}

function fillSelect(select, options, firstLabel) {
  select.innerHTML = "";
  if (firstLabel) select.add(new Option(firstLabel, "all"));
  options.forEach((c) => select.add(new Option(c, c)));
}

// ---------- Drawing the page ----------
// One row of the transaction list: number, category + date/note, amount, Edit and Delete.
function txRow(t, i) {
  const li = document.createElement("li");
  li.className = "tx-row";

  const num = document.createElement("span"); // the row number: 1, 2, 3...
  num.className = "tx-num";
  num.textContent = i + 1 + ".";

  const info = document.createElement("div");
  info.className = "tx-info";
  const title = document.createElement("strong");
  title.textContent = t.category;
  const sub = document.createElement("small");
  sub.textContent = t.date + (t.note ? " \u00b7 " + t.note : ""); // textContent = safe from XSS
  info.append(title, sub);

  const amt = document.createElement("span");
  amt.className = t.type === "income" ? "pos" : "neg";
  amt.textContent = (t.type === "income" ? "+" : "-") + money(t.cents);

  const edit = document.createElement("button");
  edit.className = "link-btn";
  edit.textContent = "Edit";
  edit.onclick = () => startEdit(t);

  const del = document.createElement("button");
  del.className = "link-btn danger";
  del.textContent = "Delete";
  del.onclick = () => removeTx(t.id);

  const buttons = document.createElement("div"); // keeps Edit and Delete together
  buttons.className = "tx-btns";
  buttons.append(edit, del);

  li.append(num, info, amt, buttons);
  return li;
}

// Empty a list element and fill it with one row per transaction (or a message if there are none).
function fillList(list, rows, emptyText) {
  list.innerHTML = "";
  if (rows.length === 0) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = emptyText;
    list.appendChild(li);
  }
  rows.forEach((t, i) => list.appendChild(txRow(t, i)));
}

// ---------- Months ----------
// Summary and Graphs only show the current month, so everything starts fresh on the 1st.
// The Transactions page has a month picker so older months are still there.
function monthKey(date) { // "2026-11"
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}
function thisMonthKey() { return monthKey(new Date()); }
function thisMonthTx() { return transactions.filter((t) => t.date.startsWith(thisMonthKey())); }

// "2026-11" -> "November 2026"
function monthName(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

// Fill the month picker: this month first, then every older month that has transactions, then "All months".
function fillFilterMonths() {
  const select = $("filter-month");
  if (!select) return;
  const before = select.value || thisMonthKey();
  const months = new Set(transactions.map((t) => t.date.slice(0, 7)));
  months.add(thisMonthKey());
  const sorted = Array.from(months).sort().reverse(); // newest first
  select.innerHTML = "";
  sorted.forEach((key) => select.add(new Option(key === thisMonthKey() ? "This month" : monthName(key), key)));
  select.add(new Option("All months", "all"));
  select.value = sorted.includes(before) || before === "all" ? before : thisMonthKey();
}

function render() {
  // Totals for this month only (only the Summary page has these boxes)
  const month = thisMonthTx();
  const income = month.filter((t) => t.type === "income").reduce((s, t) => s + t.cents, 0);
  const expense = month.filter((t) => t.type === "expense").reduce((s, t) => s + t.cents, 0);
  setText("stat-balance", money(income - expense));
  setText("stat-income", money(income));
  setText("stat-expense", money(expense));
  setText("acc-count", transactions.length);

  const newestFirst = transactions.slice().sort((a, b) => b.date.localeCompare(a.date));

  // Summary page: the five latest transactions of this month
  const monthNewestFirst = newestFirst.filter((t) => t.date.startsWith(thisMonthKey()));
  if ($("recent-list")) fillList($("recent-list"), monthNewestFirst.slice(0, 5), "Nothing this month yet. Press + to add one.");

  // Transactions page: the full list with live filtering
  if ($("tx-list")) {
    const type = $("filter-type").value;
    const cat = $("filter-category").value;
    const pickedMonth = $("filter-month") ? $("filter-month").value : "all";
    const shown = newestFirst.filter((t) =>
      (pickedMonth === "all" || t.date.startsWith(pickedMonth)) &&
      (type === "all" || t.type === type) &&
      (cat === "all" || t.category === cat));
    const net = shown.reduce((s, t) => s + (t.type === "income" ? t.cents : -t.cents), 0);
    setText("filter-summary", `Showing ${shown.length} of ${transactions.length} \u00b7 net ${money(net)}`);
    fillList($("tx-list"), shown, "No transactions for this choice.");
  }

  // Graphs page: the two pies
  if ($("pie-income")) drawPie("pie-income", "income");
  if ($("pie-expense")) drawPie("pie-expense", "expense");

  // Money weather, streak and What if? (features.js), redrawn with the same data
  if (window.refreshFeatures) window.refreshFeatures();
}

// ---------- Pie charts: income by category and expenses by category (plain SVG, no library) ----------
const SVG_NS = "http://www.w3.org/2000/svg";

// Small helper: make an SVG element, set its attributes, and optionally its text.
function svgEl(name, attrs, text) {
  const el = document.createElementNS(SVG_NS, name);
  for (const key in attrs) el.setAttribute(key, attrs[key]);
  if (text !== undefined) el.textContent = text;
  return el;
}

// Default slice colours. A category always gets the same colour (its position in the CATEGORIES list)
// unless the user picked their own.
// Violet dusk slice colours. Teal and rose are left out so a slice never looks like "income" or "expense".
const PALETTE = ["#a78bfa", "#60a5fa", "#f0abfc", "#fbbf24", "#fdba74", "#c4b5fd", "#93c5fd", "#f9a8d4", "#a5b4fc", "#94a3b8"];
let colorChoices = { expense: {}, income: {} }; // the user's own colours, saved on the server
function colorFor(type, category) {
  if (colorChoices[type] && colorChoices[type][category]) return colorChoices[type][category]; // user's choice wins
  let i = CATEGORIES[type].indexOf(category);
  if (i === -1) i = CATEGORIES[type].length; // an old category that no longer exists
  return PALETTE[i % PALETTE.length];
}

// A point on the circle: angle 0 = straight up, going clockwise.
function pointOnCircle(cx, cy, r, angle) {
  return [cx + r * Math.sin(angle), cy - r * Math.cos(angle)];
}

// Draw one pie into the element with the given id. type is "income" or "expense".
function drawPie(boxId, type) {
  const box = $(boxId);
  box.innerHTML = "";

  // Add up the money for each category of this type.
  const totals = {};
  thisMonthTx().filter((t) => t.type === type).forEach((t) => { // this month only
    totals[t.category] = (totals[t.category] || 0) + t.cents;
  });
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]); // biggest slice first
  const sum = entries.reduce((s, [, cents]) => s + cents, 0);

  if (sum === 0) {
    box.innerHTML = '<p class="muted">No ' + (type === "income" ? "income" : "expenses") + " this month yet.</p>";
    return;
  }

  const cx = 100, cy = 100, r = 90;
  const svg = svgEl("svg", {
    viewBox: "0 0 200 200",
    role: "img",
    "aria-label": (type === "income" ? "Income" : "Expenses") + " by category, pie chart",
  });

  let angle = 0; // where the next slice starts
  entries.forEach(([name, cents]) => {
    const fraction = cents / sum;
    const tip = svgEl("title", {}, `${name}: ${money(cents)} (${Math.round(fraction * 100)}%)`);
    let slice;
    if (entries.length === 1) {
      slice = svgEl("circle", { cx, cy, r, fill: colorFor(type, name) }); // one category = a full circle
    } else {
      const end = angle + fraction * 2 * Math.PI;
      const [x1, y1] = pointOnCircle(cx, cy, r, angle);
      const [x2, y2] = pointOnCircle(cx, cy, r, end);
      const large = fraction > 0.5 ? 1 : 0; // 1 = draw the long way round
      slice = svgEl("path", {
        d: `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`,
        fill: colorFor(type, name),
      });
      angle = end;
    }
    slice.setAttribute("stroke", "#1a1524"); // same colour as the card, so slices look separated
    slice.setAttribute("stroke-width", "2");
    slice.appendChild(tip); // the hover tooltip
    svg.appendChild(slice);
  });
  box.appendChild(svg);

  // The legend under the pie: colour, category, amount, percent.
  const legend = document.createElement("ul");
  legend.className = "pie-legend";
  entries.forEach(([name, cents]) => {
    const li = document.createElement("li");
    const swatch = document.createElement("i");
    swatch.className = "swatch";
    swatch.style.background = colorFor(type, name);
    const label = document.createElement("span");
    label.textContent = name;
    const amount = document.createElement("strong");
    const pct = (cents / sum) * 100;
    amount.textContent = money(cents) + " · " + (pct < 1 ? "<1" : Math.round(pct)) + "%";
    li.append(swatch, label, amount);
    legend.appendChild(li);
  });
  box.appendChild(legend);
}

// ---------- Choosing slice colours ----------
let saveTimer = null;
function saveColors() {
  clearTimeout(saveTimer); // wait until the user stops dragging the colour picker
  saveTimer = setTimeout(() => api("PUT", "/api/colors", { colors: colorChoices }), 400);
}

// Build the colour pickers for one type (a row of colour box + name for every category).
function buildColorEditor(type) {
  const box = $("colors-" + type);
  if (!box) return; // only the Graphs page has colour pickers
  box.innerHTML = "";
  const grid = document.createElement("div");
  grid.className = "color-grid";
  CATEGORIES[type].forEach((name) => {
    const label = document.createElement("label");
    label.className = "color-item";
    const picker = document.createElement("input");
    picker.type = "color";
    picker.value = colorFor(type, name);
    picker.setAttribute("aria-label", "Colour for " + name);
    picker.addEventListener("input", () => {
      colorChoices[type][name] = picker.value; // remember the choice
      drawPie("pie-" + type, type);            // update the pie straight away
      saveColors();
    });
    const text = document.createElement("span");
    text.textContent = name;
    label.append(picker, text);
    grid.appendChild(label);
  });
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "link-btn";
  reset.textContent = "Reset to default colours";
  reset.addEventListener("click", () => {
    colorChoices[type] = {};
    buildColorEditor(type);
    drawPie("pie-" + type, type);
    saveColors();
  });
  box.append(grid, reset);
}

["income", "expense"].forEach((type) => {
  if (!$("colors-btn-" + type)) return;
  $("colors-btn-" + type).addEventListener("click", () => {
    const box = $("colors-" + type);
    box.hidden = !box.hidden; // show or hide the pickers
  });
});

// Today's date as YYYY-MM-DD in the user's LOCAL time zone.
// (toISOString() uses UTC, which gives tomorrow's date in the evening in Canada.)
function todayLocal() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// ---------- Form ----------
function resetForm() {
  editingId = null;
  $("tx-form").reset();
  fillFormCategories();
  $("tx-date").value = todayLocal();
  $("form-title").textContent = "Add transaction";
  $("tx-submit").textContent = "Add";
  $("tx-error").hidden = true;
}

// Show / hide the pop-up form.
function openForm() {
  $("tx-modal").hidden = false;
  $("tx-amount").focus();
}
function closeForm() {
  $("tx-modal").hidden = true;
  resetForm();
}

function startEdit(t) {
  editingId = t.id;
  $("tx-type").value = t.type;
  fillFormCategories(t.category);
  $("tx-amount").value = (t.cents / 100).toFixed(2);
  $("tx-date").value = t.date;
  $("tx-note").value = t.note;
  $("form-title").textContent = "Edit transaction";
  $("tx-submit").textContent = "Save changes";
  $("tx-error").hidden = true;
  openForm();
}

async function removeTx(id) {
  if (!confirm("Delete this transaction?")) return;
  const { ok } = await api("DELETE", "/api/transactions/" + id);
  if (ok) { transactions = transactions.filter((t) => t.id !== id); render(); }
}

// The add/edit pop-up and the filters exist only on some pages.
if ($("tx-form")) {
  $("tx-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = {
      type: $("tx-type").value,
      amount: $("tx-amount").value,
      category: $("tx-category").value,
      date: $("tx-date").value,
      note: $("tx-note").value,
    };
    // The server checks everything again; this just gives a fast answer.
    if (data.amount === "" || Number(data.amount) <= 0) {
      $("tx-error").textContent = "Enter an amount greater than 0.";
      $("tx-error").hidden = false;
      return;
    }
    const result = editingId
      ? await api("PUT", "/api/transactions/" + editingId, data)
      : await api("POST", "/api/transactions", data);

    if (!result.ok) {
      $("tx-error").textContent = result.body.error || "Could not save.";
      $("tx-error").hidden = false;
      return;
    }
    if (editingId) transactions = transactions.map((t) => (t.id === editingId ? result.body : t));
    else transactions.push(result.body);
    closeForm(); // hides the pop-up and clears the form
    fillFilterMonths(); // a new month may have appeared in the picker
    render();
  });

  $("add-fab").addEventListener("click", () => { resetForm(); openForm(); });
  $("tx-cancel").addEventListener("click", closeForm);
  $("tx-modal").addEventListener("click", (e) => { if (e.target === $("tx-modal")) closeForm(); }); // click outside the card
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("tx-modal").hidden) closeForm(); });
  $("tx-type").addEventListener("change", () => fillFormCategories()); // Expense <-> Income changes the category list
}

if ($("filter-type")) {
  $("filter-type").addEventListener("change", () => { fillFilterCategories(); render(); });
  $("filter-category").addEventListener("change", render);
  if ($("filter-month")) $("filter-month").addEventListener("change", render);
}

// If the page stays open past midnight on the last day of the month, start the new month by itself.
let shownMonth = thisMonthKey();
setInterval(() => {
  if (thisMonthKey() !== shownMonth) {
    shownMonth = thisMonthKey();
    fillFilterMonths();
    render();
  }
}, 60 * 1000); // check once a minute

// ---------- Tabs: light up the tab of the section you are looking at ----------
// (Clicking a tab scrolls to its section by itself, because the tab is a link to "#graphs" etc.)
(function () {
  const tabs = Array.from(document.querySelectorAll('.tab[href^="#"]'));
  if (tabs.length === 0 || !("IntersectionObserver" in window)) return;
  function mark(id) {
    tabs.forEach((tab) => {
      if (tab.getAttribute("href") === "#" + id) tab.setAttribute("aria-current", "true");
      else tab.removeAttribute("aria-current");
    });
  }
  // A section counts as "current" while it crosses a thin band a little above the middle of the screen.
  const watcher = new IntersectionObserver((entries) => {
    entries.forEach((entry) => { if (entry.isIntersecting) mark(entry.target.id); });
  }, { rootMargin: "-35% 0px -55% 0px" });
  tabs.forEach((tab) => {
    const section = document.getElementById(tab.getAttribute("href").slice(1));
    if (section) watcher.observe(section);
  });
})();

// ---------- Start ----------
// Menu links like "/dashboard.html#add" and "#colors" end up here.
function handleHash() {
  if (location.hash === "#add" && $("tx-modal")) {
    resetForm();
    openForm();
  } else if (location.hash === "#colors" && $("colors-income")) {
    ["income", "expense"].forEach((type) => { $("colors-" + type).hidden = false; });
    $("pie-income").scrollIntoView({ behavior: "smooth", block: "center" });
  } else {
    return;
  }
  history.replaceState(null, "", location.pathname); // clear the #word so the same link works again
}
window.addEventListener("hashchange", handleHash);

async function init() {
  const me = await api("GET", "/api/me");
  if (me.ok) {
    CATEGORIES = me.body.categories;
    setText("acc-username", me.body.username);
    setText("acc-email", me.body.email);
    setText("acc-since", new Date(me.body.createdAt).toLocaleDateString());
    const saved = me.body.colors || {};
    colorChoices = { expense: saved.expense || {}, income: saved.income || {} };
  }
  fillFilterCategories();
  if ($("tx-form")) resetForm();
  buildColorEditor("income");
  buildColorEditor("expense");
  const list = await api("GET", "/api/transactions");
  if (list.ok) transactions = list.body;
  fillFilterMonths();
  render();
  handleHash();
}
init();

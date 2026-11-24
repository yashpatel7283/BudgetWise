// features.js: three dashboard extras.
//   1. Money weather: a sunny, cloudy or stormy forecast based on this month's spending against your budget.
//   2. Spending streak: how many days in a row you have been "on pace" with your budget.
//   3. What if?: a slider that shows how much you'd save by spending less in one category.
// It only READS the transactions that app.js already loaded. It draws into its own boxes and exposes one
// function, window.refreshFeatures(), which app.js calls every time it redraws the page.

(function () {
  const BUDGET_KEY = "budgetwise.monthlyBudget"; // saved in THIS browser only, in cents

  // Small helpers. They are inside this file so they can't clash with names in app.js.
  const $ = (id) => document.getElementById(id);
  const setText = (id, value) => { const el = $(id); if (el) el.textContent = value; };
  const dollars = (cents) => new Intl.NumberFormat(undefined, { style: "currency", currency: "CAD" }).format(cents / 100);

  // ----- Dates -----
  function today() {
    const d = new Date();
    const year = d.getFullYear();
    const month = d.getMonth(); // 0 = January
    return {
      prefix: year + "-" + String(month + 1).padStart(2, "0"), // e.g. "2026-11"
      day: d.getDate(),                                        // 1 to 31
      daysInMonth: new Date(year, month + 1, 0).getDate(),     // day 0 of next month = last day of this month
    };
  }
  function thisMonth() {
    const prefix = today().prefix;
    return transactions.filter((t) => t.date.startsWith(prefix));
  }
  function totals(list) {
    let income = 0;
    let expense = 0;
    list.forEach((t) => { if (t.type === "income") income += t.cents; else expense += t.cents; });
    return { income, expense };
  }

  // ----- The budget (saved in this browser) -----
  function readBudget() {
    try { return Number(localStorage.getItem(BUDGET_KEY)) || 0; } catch (e) { return 0; }
  }
  function saveBudget(cents) {
    try { localStorage.setItem(BUDGET_KEY, String(cents)); } catch (e) { /* storage is turned off */ }
  }

  // ----- 1. Money weather -----
  function drawWeather(month, budget) {
    const box = $("weather-box");
    if (!box) return;
    const spent = month.expense;
    let state;
    let icon;
    let title;
    let detail;
    let share = 0; // how much of the budget is used, as a fraction (0.5 = half)

    if (budget <= 0) {
      state = "none"; icon = "🌫️"; title = "No forecast yet";
      detail = "Add some income, or save a monthly budget below, and the weather appears.";
    } else {
      share = spent / budget;
      const percent = Math.round(share * 100);
      if (share <= 0.7) {
        state = "sunny"; icon = "☀️"; title = "Sunny";
        detail = `You've spent ${percent}% of your budget. Clear skies.`;
      } else if (share <= 1) {
        state = "cloudy"; icon = "⛅"; title = "Cloudy";
        detail = `You've spent ${percent}% of your budget. Keep an eye on it.`;
      } else {
        state = "stormy"; icon = "⛈️"; title = "Stormy";
        detail = `You're ${dollars(spent - budget)} over budget this month.`;
      }
    }

    box.dataset.state = state; // the CSS colours the budget bar from this
    setText("weather-icon", icon);
    setText("weather-title", title);
    setText("weather-text", detail);
    const bar = $("budget-bar");
    if (bar) bar.style.width = Math.min(100, Math.round(share * 100)) + "%";
  }

  // ----- 2. Spending streak -----
  // A day counts as "good" when your total spending for that month, up to and including that day,
  // is no more than your monthly budget. Days with no entries still count.
  // The streak starts on the date of your oldest transaction and breaks on the first day you go over budget.

  function dayKey(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function dateFromKey(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d, 12); // noon, so a daylight-saving change can't move the day
  }

  // Returns the current streak (days in a row, ending today) and the longest one ever.
  function streakStats(budget) {
    const spentOn = {}; // "2026-11-03" -> cents spent that day
    transactions.forEach((t) => {
      if (t.type === "expense") spentOn[t.date] = (spentOn[t.date] || 0) + t.cents;
    });

    const oldest = transactions.map((t) => t.date).sort()[0]; // dates are "YYYY-MM-DD", so text order = date order
    const startKey = oldest;
    if (!startKey || budget <= 0) return { current: 0, longest: 0 };

    const todayKey = dayKey(new Date());
    const cursor = dateFromKey(startKey);
    let monthKey = "";   // "2026-11", so we know when a new month starts
    let monthSpent = 0;  // spending so far in the current month
    let run = 0;
    let longest = 0;

    while (dayKey(cursor) <= todayKey) {
      const key = dayKey(cursor);
      if (key.slice(0, 7) !== monthKey) { monthKey = key.slice(0, 7); monthSpent = 0; } // new month, fresh budget
      monthSpent += spentOn[key] || 0;

      const good = monthSpent <= budget;
      run = good ? run + 1 : 0; // going over budget resets the streak
      longest = Math.max(longest, run);
      cursor.setDate(cursor.getDate() + 1); // move to the next calendar day
    }
    return { current: run, longest };
  }

  function drawStreak(budget) {
    const { current, longest } = streakStats(budget);

    let message;
    if (budget <= 0) message = "Save a budget to start a streak";
    else if (current === 0) message = "Over budget this month. Your streak starts again next month.";
    else if (current >= 30) message = "🏆 A whole month in a row!";
    else message = "days in a row under budget";

    setText("streak-count", current);
    setText("streak-text", message);
    setText("streak-best", longest);
    drawStreakWarning(budget);
  }

  // Red warning when this month's spending gets close to the budget (80% or more),
  // so the user knows the next big purchase could break the streak.
  const WARN_AT = 0.8;
  function drawStreakWarning(budget) {
    const box = $("streak-warning");
    if (!box) return;
    const spent = totals(thisMonth()).expense;

    if (budget <= 0 || spent < budget * WARN_AT) {
      box.hidden = true; // nothing to warn about
      return;
    }
    if (spent > budget) {
      box.textContent = `⚠️ You're ${dollars(spent - budget)} over budget this month, so your streak is broken. It starts again on the 1st.`;
    } else {
      const percent = Math.round((spent / budget) * 100);
      box.textContent = `⚠️ You've used ${percent}% of your budget. Only ${dollars(budget - spent)} left before your streak breaks.`;
    }
    box.hidden = false;
  }

  // ----- 3. What if? -----
  function fillWhatIfCategories() {
    const select = $("whatif-category");
    if (!select || select.options.length > 0 || CATEGORIES.expense.length === 0) return;
    CATEGORIES.expense.forEach((name) => select.add(new Option(name, name)));
  }
  function updateWhatIf() {
    const select = $("whatif-category");
    const slider = $("whatif-cut");
    if (!select || !slider || select.options.length === 0) return;

    const category = select.value;
    const percent = Number(slider.value);
    setText("whatif-cut-label", percent + "%");

    const spent = thisMonth()
      .filter((t) => t.type === "expense" && t.category === category)
      .reduce((sum, t) => sum + t.cents, 0);
    const saved = Math.round((spent * percent) / 100);

    setText("whatif-month", dollars(saved));
    setText("whatif-year", dollars(saved * 12));
    setText("whatif-text", spent === 0
      ? `You haven't spent anything on ${category} this month, so there's nothing to cut yet.`
      : `You spent ${dollars(spent)} on ${category} this month. Cutting it by ${percent}% leaves ${dollars(spent - saved)}.`);
  }

  // ----- Redraw everything. app.js calls this after every redraw. -----
  function refreshAll() {
    const month = totals(thisMonth());
    // Budget: the one you saved, or this month's income if you haven't saved one
    const budget = readBudget() || month.income;
    drawWeather(month, budget);
    drawStreak(readBudget()); // the streak only uses the budget you saved
    fillWhatIfCategories();
    updateWhatIf();
  }
  window.refreshFeatures = refreshAll;


  // ----- Listeners, set up once -----
  const budgetInput = $("budget-input");
  if (budgetInput && readBudget()) budgetInput.value = readBudget() / 100;

  const budgetForm = $("budget-form");
  if (budgetForm) {
    budgetForm.addEventListener("submit", (event) => {
      event.preventDefault(); // stop the browser reloading the page
      const dollarsTyped = Number(budgetInput.value);
      if (!(dollarsTyped > 0)) {
        setText("weather-text", "Type a budget bigger than 0 first.");
        return;
      }
      saveBudget(Math.round(dollarsTyped * 100));
      refreshAll();
    });
  }

  const slider = $("whatif-cut");
  if (slider) slider.addEventListener("input", updateWhatIf); // "input" fires while you drag
  const categoryPick = $("whatif-category");
  if (categoryPick) categoryPick.addEventListener("change", updateWhatIf);
})();

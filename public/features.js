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
  // A day is "on pace" if your spending so far this month is no more than the budget's share for those days.
  // Example: budget $1,500 in a 30-day month, so by day 10 you may have spent up to $500.
  // The streak counts back from today for as long as every day was on pace.
  function drawStreak(budget) {
    const now = today();
    const spentOnDay = new Array(now.day + 1).fill(0);
    thisMonth().forEach((t) => {
      const day = Number(t.date.slice(8, 10));
      if (t.type === "expense" && day <= now.day) spentOnDay[day] += t.cents;
    });

    const onPace = [];
    let running = 0;
    for (let day = 1; day <= now.day; day++) {
      running += spentOnDay[day];
      onPace[day] = budget > 0 && running <= (budget * day) / now.daysInMonth;
    }

    let streak = 0;
    for (let day = now.day; day >= 1 && onPace[day]; day--) streak++;

    let message;
    if (budget <= 0) message = "Set a budget to start a streak";
    else if (streak === 0) message = "Off pace today. Spend less to start a new streak";
    else if (streak >= 30) message = "🏆 A whole month on track!";
    else if (streak >= 7) message = "🔥 A week on track in a row!";
    else message = "days on track in a row";

    setText("streak-count", streak);
    setText("streak-text", message);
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
    drawStreak(budget);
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

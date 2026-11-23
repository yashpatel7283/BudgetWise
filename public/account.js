// account.js: fills in the "Your account" card on the dashboard:
// full name, @username, picture, birthday, and a birthday message on the day itself.
// (app.js still fills in the email, "member since" and the transaction count.)

(async function () {
  const $ = (id) => document.getElementById(id);
  if (!$("acc-fullname")) return; // not on the dashboard

  let res;
  try { res = await fetch("/api/me"); } catch (e) { return; }
  if (!res.ok) return;
  const me = await res.json();
  me.firstName = me.firstName || "";   // treat a missing name as empty text
  me.lastName = me.lastName || "";

  // Name: "Yash Patel", or the username if this account has no name yet
  const fullName = (me.firstName + " " + me.lastName).trim();
  $("acc-fullname").textContent = fullName || me.username;
  $("acc-username").textContent = me.username;
  $("acc-missing").hidden = Boolean(fullName && me.birthday);

  // Picture (menu.js gives us BW.renderAvatar: the photo, or the first letter in a circle)
  if (window.BW && window.BW.renderAvatar) window.BW.renderAvatar($("acc-avatar"), me.avatar, fullName || me.username);

  // Birthday: "March 4, 2004". Built from the numbers so the time zone can't shift it by a day.
  if (me.birthday) {
    const [y, m, d] = me.birthday.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    $("acc-birthday").textContent = date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

    const today = new Date();
    if (today.getMonth() === m - 1 && today.getDate() === d) {
      $("acc-bday-msg").textContent = "🎂 Happy birthday, " + (me.firstName || me.username) + "!";
      $("acc-bday-msg").hidden = false;
    }
  }
})();

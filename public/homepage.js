// homepage.js — the mobile menu, and the "slide up as you scroll" effect.

// ---------- Mobile navigation menu ----------
const navToggle = document.getElementById("nav-toggle");
const mainNav = document.getElementById("main-nav");

navToggle.addEventListener("click", () => {
  const isOpen = mainNav.classList.toggle("open");
  navToggle.setAttribute("aria-expanded", isOpen);
});

// ---------- Slide up when scrolled into view ----------
// Adding "js-ready" tells the CSS it may hide ".reveal" things until we show them.
// If this script fails, nothing is hidden, so the page can never end up blank.
document.documentElement.classList.add("js-ready");

const revealItems = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const watcher = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("in"); // the CSS animates it into place
        watcher.unobserve(entry.target);  // only once
      }
    });
  }, { threshold: 0.15 });
  revealItems.forEach((item) => watcher.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add("in")); // very old browser: just show everything
}

// ---------- Highlight the menu link of the section you are looking at ----------
// (Clicking a link scrolls to its section by itself, because it is a link to "#features" etc.)
const navLinks = Array.from(document.querySelectorAll('.main-nav a[href^="#"]'));
if (navLinks.length > 0 && "IntersectionObserver" in window) {
  const sectionWatcher = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      navLinks.forEach((link) => {
        if (link.getAttribute("href") === "#" + entry.target.id) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    });
  }, { rootMargin: "-35% 0px -55% 0px" });
  navLinks.forEach((link) => {
    const section = document.getElementById(link.getAttribute("href").slice(1));
    if (section) sectionWatcher.observe(section);
  });
}

// On a phone, close the menu after choosing a link
navLinks.forEach((link) => link.addEventListener("click", () => {
  mainNav.classList.remove("open");
  navToggle.setAttribute("aria-expanded", "false");
}));

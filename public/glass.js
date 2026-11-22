// glass.js: a spot of light that follows the mouse across each glass card.
// It only sets two CSS variables (--mx and --my); glass.css draws the light with them.

const glassSurfaces = ".panel, .stat, .feature-card, .step, .hero-card, .auth-card, .about-home-card, .cta-band, .site-header";

document.addEventListener("pointermove", (event) => {
  // Find the glass card under the mouse (if any)
  const card = event.target.closest ? event.target.closest(glassSurfaces) : null;
  if (!card) return;
  const box = card.getBoundingClientRect();
  card.style.setProperty("--mx", ((event.clientX - box.left) / box.width) * 100 + "%");
  card.style.setProperty("--my", ((event.clientY - box.top) / box.height) * 100 + "%");
}, { passive: true });

// glass.js: a spot of light that follows the mouse across each glass card.
// It only sets two CSS variables (--mx and --my); glass.css draws the light with them.

const glassSurfaces = ".panel, .stat, .feature-card, .step, .hero-card, .auth-card, .about-home-card, .cta-band, .site-header";

// Moving the mouse fires many events per frame, so we only do the work once per frame.
let lastEvent = null;
let queued = false;

function moveLight() {
  queued = false;
  const event = lastEvent;
  // Find the glass card under the mouse (if any)
  const card = event.target.closest ? event.target.closest(glassSurfaces) : null;
  if (!card) return;
  const box = card.getBoundingClientRect();
  card.style.setProperty("--mx", ((event.clientX - box.left) / box.width) * 100 + "%");
  card.style.setProperty("--my", ((event.clientY - box.top) / box.height) * 100 + "%");
}

document.addEventListener("pointermove", (event) => {
  lastEvent = event;
  if (!queued) {
    queued = true;
    requestAnimationFrame(moveLight);
  }
}, { passive: true });

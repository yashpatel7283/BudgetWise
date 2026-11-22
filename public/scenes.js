// scenes.js: makes each section a full-screen "scene" that fades/blurs in and out as you scroll.
// It does NOT draw anything itself. It measures where each scene is and writes two numbers
// onto it (--enter and --leave, each 0 to 1); scenes.css turns those numbers into the effect.

// 1. People who asked their computer for less motion get the normal page, with no effect.
const wantsLessMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

if (!wantsLessMotion) {
  // 2. Pick the sections that become scenes (dashboard sections, or the home page sections).
  const scenes = Array.from(document.querySelectorAll(".dash-section, .hero, .features, .how-it-works, .about-home"));

  if (scenes.length > 1) {
    document.documentElement.classList.add("scenes");
    scenes.forEach((scene) => scene.classList.add("scene"));

    // Give each scene its own effect. Transactions ALWAYS slides in from the right, and the two Graphs always come together from opposite sides;
    // the others get a different effect each, shuffled every time the page loads.
    // (Want the same order every time? Change RANDOM_EFFECTS to false.)
    const RANDOM_EFFECTS = true;
    const effects = ["rise", "drop", "slide-left", "zoom", "tilt", "slide-right"];
    const pool = effects.filter((name) => name !== "slide-right");
    if (RANDOM_EFFECTS) {
      for (let i = pool.length - 1; i > 0; i--) {            // shuffle the list (Fisher-Yates)
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
    }
    let nextEffect = 0;
    scenes.forEach((scene) => {
      if (scene.id === "transactions") {
        scene.dataset.fx = "slide-right";
      } else if (scene.id === "graphs") {
        scene.dataset.fx = "converge";                       // the two graphs fly in from opposite sides
      } else {
        scene.dataset.fx = pool[nextEffect % pool.length];   // each scene takes the next unused effect
        nextEffect++;
      }
    });

    // Transaction rows: slide in from the right one after another when they come on screen
    const rowObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => entry.target.classList.toggle("shown", entry.isIntersecting));
    }, { threshold: 0.2 });

    function prepareRows(list) {
      Array.from(list.children).forEach((row, index) => {
        if (row.classList.contains("slide-row")) return;
        row.classList.add("slide-row");
        row.style.setProperty("--i", index % 10);            // the delay: row 0 first, then 1, 2, 3...
        rowObserver.observe(row);
      });
    }
    ["tx-list", "recent-list"].forEach((id) => {
      const list = document.getElementById(id);
      if (!list) return;
      prepareRows(list);
      // the lists are redrawn by app.js whenever data changes, so watch for new rows
      new MutationObserver(() => prepareRows(list)).observe(list, { childList: true });
    });

    // The floating header's height changes with window size (tabs wrap, text scales), so measure it
    // and tell the CSS (--header-h) how much room to leave at the top of every scene.
    const header = document.querySelector(".site-header");
    function measureHeader() {
      if (header) document.documentElement.style.setProperty("--header-h", header.offsetHeight + 12 + "px");
      // The header sits in the page flow, so the first scene would start BELOW it and the page would
      // "snap" down on load. Pull the first scene up to the very top (its padding keeps its content clear of the header).
      scenes[0].style.marginTop = "0px";
      scenes[0].style.marginTop = -pageTop(scenes[0]) + "px";
    }
    measureHeader();
    window.addEventListener("resize", measureHeader);
    // the header can change height after the page loads (your name and avatar arrive from the server), so watch it
    if (header && window.ResizeObserver) new ResizeObserver(measureHeader).observe(header);

    const clamp = (n) => Math.max(0, Math.min(1, n));
    let waiting = false;

    // Where a scene REALLY sits on the page. getBoundingClientRect() would include the
    // shrink/slide effect, which would confuse the measuring. offsetTop ignores effects.
    function pageTop(element) {
      let top = 0;
      while (element) {
        top += element.offsetTop;
        element = element.offsetParent;
      }
      return top;
    }

    // 3. Work out, for every scene, how far it is into entering or leaving the screen.
    function update() {
      waiting = false;
      const vh = window.innerHeight;
      const zone = vh * 0.8;                       // how much of the screen the transition takes up

      scenes.forEach((scene, index) => {
        const top = pageTop(scene) - window.scrollY;        // distance from the top of the screen
        const bottom = top + scene.offsetHeight;
        // Entering: its top edge is still below the top of the screen (the first scene is just there)
        const enter = index === 0 ? 0 : clamp(top / zone);
        // Leaving: its bottom edge is rising off the top (the last scene never leaves)
        const isLast = index === scenes.length - 1;
        const leave = isLast ? 0 : clamp(1 - bottom / zone);

        // Skip scenes that are nowhere near the screen, and don't redo work for nothing
        scene.style.setProperty("--enter", enter.toFixed(3));
        scene.style.setProperty("--leave", leave.toFixed(3));
        scene.classList.toggle("in-motion", enter > 0 || leave > 0);
      });
    }

    // 4. Run update() while scrolling, but at most once per screen refresh (smooth and cheap).
    function onScroll() {
      if (!waiting) {
        waiting = true;
        requestAnimationFrame(update);
      }
    }

    // 5. Links like #transactions: the browser would aim at the shrunken/slid scene and land in
    //    the wrong spot, so we scroll to the scene's real position ourselves.
    function goTo(id, smooth) {
      const scene = scenes.find((s) => s.id === id);
      if (!scene) return false;
      window.scrollTo({ top: pageTop(scene), behavior: smooth ? "smooth" : "instant" });
      return true;
    }

    document.addEventListener("click", (event) => {
      const link = event.target.closest ? event.target.closest("a[href]") : null;
      if (!link) return;
      const url = new URL(link.href, location.href);
      if (url.pathname !== location.pathname || !url.hash) return;   // only links to this same page
      if (goTo(url.hash.slice(1), true)) {
        event.preventDefault();
        history.replaceState(null, "", url.hash);
      }
    });

    // 6. Gentle snapping: when you stop scrolling close to the top of a scene, glide to it exactly.
    //    "Close" means within a quarter of the window height, so long scenes can still be scrolled freely.
    let snapTimer;
    function snapToNearest() {
      const y = window.scrollY;
      let best = null;
      scenes.forEach((scene) => {
        const target = pageTop(scene);
        const distance = Math.abs(y - target);
        if (distance < window.innerHeight * 0.25 && (!best || distance < best.distance)) best = { target, distance };
      });
      if (best && best.distance > 2) window.scrollTo({ top: best.target, behavior: "smooth" });
    }
    window.addEventListener("scroll", () => {
      clearTimeout(snapTimer);
      snapTimer = setTimeout(snapToNearest, 180);        // wait until the scrolling has stopped
    }, { passive: true });

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    // The dashboard fills its lists after loading, which changes heights, so re-check a bit later too.
    window.addEventListener("load", () => {
      update();
      if (location.hash) goTo(location.hash.slice(1), false);   // arriving with #something in the address
      setTimeout(update, 600);
    });
    update();
  }
}

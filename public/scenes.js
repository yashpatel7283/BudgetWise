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
      measure(); // the scenes moved, so measure their positions again
    }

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

    // Scene positions on the page, measured once and kept (measuring on every scroll frame is slow).
    // They are measured again when the window or a scene changes size.
    let positions = [];
    function measure() {
      positions = scenes.map((scene) => ({ top: pageTop(scene), height: scene.offsetHeight }));
      onScroll();
    }

    // 3. Work out, for every scene, how far it is into entering or leaving the screen.
    //    A scene is fully visible while its top is above 35% of the screen AND its bottom is below 45%.
    //    So in a tall scene (like Graphs with "What if?" at the bottom) you can scroll all the way down
    //    and read the last box clearly; it only starts fading once it is in the top part of the screen.
    function update() {
      waiting = false;
      const vh = window.innerHeight;
      const y = window.scrollY;

      scenes.forEach((scene, index) => {
        const top = positions[index].top - y;              // distance from the top of the screen
        const bottom = top + positions[index].height;
        const isLast = index === scenes.length - 1;
        const enter = index === 0 ? 0 : clamp((top - vh * 0.35) / (vh * 0.5));   // fades in as its top rises from 85% to 35%
        const leave = isLast ? 0 : clamp((vh * 0.45 - bottom) / (vh * 0.5));     // fades out as its bottom rises from 45% to -5%

        const e = enter.toFixed(3);
        const l = leave.toFixed(3);
        if (scene.dataset.e === e && scene.dataset.l === l) return;   // nothing changed: skip (saves work)
        scene.dataset.e = e;
        scene.dataset.l = l;
        scene.style.setProperty("--enter", e);
        scene.style.setProperty("--leave", l);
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

    // 6. Gentle snapping: when you stop scrolling VERY close to the top of a scene, glide to it exactly.
    //    "Very close" = within 12% of the window height, so it only tidies up, it never drags you around.
    //    Don't want it at all? Change SNAP to false.
    const SNAP = true;
    let snapTimer;
    function snapToNearest() {
      const y = window.scrollY;
      let best = null;
      positions.forEach((pos) => {
        const distance = Math.abs(y - pos.top);
        if (distance < window.innerHeight * 0.12 && (!best || distance < best.distance)) best = { target: pos.top, distance };
      });
      if (best && best.distance > 2) window.scrollTo({ top: best.target, behavior: "smooth" });
    }
    if (SNAP) {
      window.addEventListener("scroll", () => {
        clearTimeout(snapTimer);
        snapTimer = setTimeout(snapToNearest, 250);        // wait until the scrolling has really stopped
      }, { passive: true });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    // Scenes change height when lists fill in or a transaction is added, so re-measure then
    if (window.ResizeObserver) {
      const watcher = new ResizeObserver(measure);
      scenes.forEach((scene) => watcher.observe(scene));
    }
    // The dashboard fills its lists after loading, which changes heights, so re-check a bit later too.
    window.addEventListener("load", () => {
      measure();
      if (location.hash) goTo(location.hash.slice(1), false);   // arriving with #something in the address
      setTimeout(measure, 600);
    });

    // Start: measure the header (which also measures the scenes), and again whenever it changes size
    // (it can change after loading, when your name and avatar arrive from the server).
    measureHeader();
    window.addEventListener("resize", measureHeader);
    if (header && window.ResizeObserver) new ResizeObserver(measureHeader).observe(header);
  }
}

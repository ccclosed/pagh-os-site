// pagh — темы, пиксельный фон, демо и интерактивные элементы страницы.
(() => {
  const root = document.documentElement;
  const THEMES = ["nord", "amber", "green", "paper", "synth"];
  const STORE = "pagh.theme";

  const themeName = document.querySelector("[data-theme-name]");
  const cycleBtn = document.querySelector("[data-theme-cycle]");
  const hero = document.querySelector(".hero");
  const canvas = document.querySelector(".pixel-wave");
  const video = document.querySelector(".demo-card video");
  const dlg = document.querySelector("[data-lightbox]");
  const motionBtn = document.querySelector("[data-motion-toggle]");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const saveData = navigator.connection?.saveData;
  let motion = !reduced.matches && !saveData;
  try {
    if (localStorage.getItem("pagh.motion") === "off") motion = false;
  } catch {}

  const wave = createWave(canvas);

  function applyTheme(name, persist = true) {
    if (!THEMES.includes(name)) name = "nord";
    root.dataset.theme = name;
    if (themeName) themeName.textContent = name;
    const colors = getComputedStyle(root);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", colors.getPropertyValue("--bg").trim());
    wave?.setColor(colors.getPropertyValue("--accent").trim());
    if (!persist) return;
    try {
      localStorage.setItem(STORE, name);
    } catch {}
  }

  // ?theme=paper — для QA и шеринга конкретной темы, без записи в localStorage.
  const fromUrl = new URLSearchParams(location.search).get("theme");
  if (fromUrl && THEMES.includes(fromUrl)) {
    applyTheme(fromUrl, false);
  } else {
    let saved = null;
    try {
      saved = localStorage.getItem(STORE);
    } catch {}
    applyTheme(saved || "nord");
  }

  if (cycleBtn) {
    cycleBtn.addEventListener("click", () => {
      const i = THEMES.indexOf(root.dataset.theme);
      applyTheme(THEMES[(i + 1) % THEMES.length]);
    });
  }

  // T переключает тему, но не мешает печатать и не мешает браузерным шорткатам.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "t" && e.key !== "T") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const i = THEMES.indexOf(root.dataset.theme);
    applyTheme(THEMES[(i + 1) % THEMES.length]);
  });

  // --- Пиксельные волны --------------------------------------------------
  function createWave(canvas) {
    if (!canvas || !("ResizeObserver" in window)) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Одна точка буфера занимает несколько CSS-пикселей даже на HiDPI.
    let color, time = 0, last = 0, delay, timer, frame;
    let pointer = 0, drift = 0, ripple;
    new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const scale = Math.max(3, width / 560, height / 480);
      canvas.width = Math.round(width / scale);
      canvas.height = Math.round(height / scale);
      delay = 1000 / (width <= 768 || matchMedia("(pointer: coarse)").matches ? 12 : 20);
      draw();
    }).observe(canvas);

    function draw() {
      const { width, height } = canvas;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      // Две ленты из точек. Волны считаем по столбцам, а не для каждого пикселя.
      for (let band = 0; band < 2; band++) {
        const phase = time * (band ? -0.65 : 0.8) + drift + band * 2;
        for (let x = 0; x < width; x += 3) {
          const u = x / width;
          const angle = u * 7 + phase;
          const mid = height * ((band ? 0.78 : 0.16) + 0.09 * Math.sin(angle) + 0.04 * Math.cos(x * 0.045 - phase));
          const spread = 2.8 + 1.65 * Math.cos(angle * 1.5 - phase);
          const strength = 0.13 + 0.32 * (2 * u - 1) ** 4;
          for (let row = -7; row <= 7; row++) {
            ctx.globalAlpha = strength * (1 - Math.abs(row) / 8);
            ctx.fillRect(x, Math.round(mid + row * spread), 1, 1);
          }
        }
      }
      if (ripple) {
        const age = (time - ripple.start) / 0.85;
        if (age >= 1) {
          ripple = null;
          return;
        }
        const radius = 40 * (1 - (1 - age) ** 2);
        ctx.globalAlpha = (1 - age) * 0.7;
        for (let i = 0; i < 48; i++) {
          const a = i * Math.PI / 24;
          ctx.fillRect(Math.round(ripple.x + radius * Math.cos(a)), Math.round(ripple.y + radius * Math.sin(a)), 1, 1);
        }
      }
    }

    function tick(now) {
      time += Math.min(0.15, (now - last) / 1000);
      last = now;
      drift += (pointer - drift) * 0.12;
      draw();
      timer = setTimeout(() => { frame = requestAnimationFrame(tick); }, delay);
    }

    hero.addEventListener("pointermove", (e) => {
      if (e.pointerType === "mouse") pointer = e.clientX / innerWidth - 0.5;
    }, { passive: true });
    hero.addEventListener("pointerleave", () => { pointer = 0; });
    hero.addEventListener("pointerdown", (e) => {
      if (!motion || e.button !== 0 || e.target.closest("a, button")) return;
      const rect = canvas.getBoundingClientRect();
      ripple = {
        x: (e.clientX - rect.left) * canvas.width / rect.width,
        y: (e.clientY - rect.top) * canvas.height / rect.height,
        start: time,
      };
    }, { passive: true });

    return {
      setColor(value) {
        color = value;
        draw();
      },
      setRunning(running) {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        if (running) {
          last = performance.now();
          frame = requestAnimationFrame(tick);
        }
      },
    };
  }

  // --- Видимость, пауза и экономия трафика -------------------------------
  let heroVisible = false;
  let demoVisible = false;
  let autoPlay = !saveData;
  let pausedByPage = false;

  function syncPlayback() {
    const visible = !document.hidden && !dlg?.open;
    const running = motion && visible && heroVisible;
    if (hero.classList.contains("is-live") !== running) {
      hero.classList.toggle("is-live", running);
      wave?.setRunning(running);
    }
    if (!visible || !demoVisible || !motion) {
      if (!video.paused) {
        pausedByPage = true;
        video.pause();
      }
    } else if (video.paused && autoPlay) {
      video.play().catch((e) => {
        if (e.name !== "AbortError") autoPlay = false;
      });
    }
  }

  // Не отменять ручную паузу пользователя при возврате к демо.
  video.addEventListener("pause", () => {
    if (!pausedByPage) autoPlay = false;
    pausedByPage = false;
  });
  video.addEventListener("play", () => { autoPlay = true; });

  function setMotion(enabled) {
    motion = enabled;
    root.dataset.motion = enabled ? "on" : "off";
    motionBtn.title = enabled ? "Приостановить анимацию" : "Включить анимацию";
    motionBtn.setAttribute("aria-label", motionBtn.title);
    syncPlayback();
  }
  setMotion(motion);
  motionBtn.hidden = false;
  motionBtn.addEventListener("click", () => {
    setMotion(!motion);
    try {
      localStorage.setItem("pagh.motion", root.dataset.motion);
    } catch {}
  });
  reduced.addEventListener("change", () => {
    let enabled = !reduced.matches && !saveData;
    try {
      if (localStorage.getItem("pagh.motion") === "off") enabled = false;
    } catch {}
    setMotion(enabled);
  });
  document.addEventListener("visibilitychange", syncPlayback);
  if ("IntersectionObserver" in window) {
    const visibility = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === hero) heroVisible = entry.isIntersecting;
        if (entry.target === video) demoVisible = entry.intersectionRatio >= 0.25;
      }
      syncPlayback();
    }, { threshold: [0, 0.25] });
    visibility.observe(hero);
    visibility.observe(video);
  }

  // --- Переключение снимков в окне рабочего стола -----------------------
  const apps = document.querySelector(".screen-apps");
  const screen = document.querySelector(".screen-shell img");
  const title = document.querySelector("[data-screen-title]");
  const index = document.querySelector("[data-screen-index]");
  const desktop = { src: screen.src, alt: screen.alt };
  const buttons = [...apps.querySelectorAll("button")];
  apps.hidden = false;
  buttons.forEach((btn, i) => {
    btn.addEventListener("click", () => {
      if (btn.getAttribute("aria-pressed") === "true") return;
      const image = i ? document.getElementById(btn.dataset.app) : desktop;
      for (const item of buttons) item.setAttribute("aria-pressed", String(item === btn));
      index.textContent = String(i + 1).padStart(2, "0");
      title.textContent = i ? btn.textContent.trim() : "рабочий стол";
      screen.alt = image.alt;
      screen.onload = () => {
        if (motion) screen.animate([{ opacity: 0.3, transform: "scale(.98)" }, { opacity: 1, transform: "none" }], 220);
      };
      screen.src = image.src;
    });
  });

  // --- nav ---------------------------------------------------------------
  const nav = document.getElementById("nav");
  const navToggle = document.querySelector("[data-nav-toggle]");
  if (nav && navToggle) {
    navToggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", String(open));
    });
    nav.addEventListener("click", (e) => {
      if (e.target.closest("a")) {
        nav.classList.remove("open");
        navToggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  // --- copy --------------------------------------------------------------
  document.querySelectorAll(".code .copy").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pre = btn.parentElement.querySelector("pre");
      if (!pre) return;
      const text = pre.innerText.replace(/\n+$/, "");
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      const old = btn.textContent;
      btn.textContent = "скопировано";
      btn.classList.add("done");
      setTimeout(() => {
        btn.textContent = old;
        btn.classList.remove("done");
      }, 1400);
    });
  });

  // --- reveal ------------------------------------------------------------
  const reveal = document.querySelectorAll(".reveal, .feature, .shot, .visual-chip");
  if ("IntersectionObserver" in window && Element.prototype.animate) {
    const io = new IntersectionObserver(
      (entries) => {
        let delay = 0;
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) continue;
          io.unobserve(target);
          if (!motion) continue;
          target.animate(
            [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }],
            { duration: 400, delay, fill: "backwards", easing: "ease-out" }
          );
          delay = Math.min(140, delay + 55);
        }
      },
      { rootMargin: "0px 0px 24px 0px" }
    );
    reveal.forEach((el) => io.observe(el));
  }

  // --- lightbox ----------------------------------------------------------
  const lbImg = document.querySelector("[data-lb-img]");
  const lbTitle = document.querySelector("[data-lb-title]");
  if (dlg && lbImg) {
    document.querySelectorAll(".shot[data-full]").forEach((shot) => {
      shot.addEventListener("click", () => {
        lbImg.src = shot.dataset.full;
        lbImg.alt = shot.querySelector("img")?.alt || "";
        if (lbTitle) lbTitle.textContent = shot.dataset.title || "";
        dlg.showModal();
        syncPlayback();
      });
    });
    const close = () => dlg.close();
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg || e.target.closest("[data-lb-close]")) close();
    });
    dlg.addEventListener("close", () => {
      lbImg.removeAttribute("src");
      syncPlayback();
    });
  }

  // --- year --------------------------------------------------------------
  const year = document.querySelector("[data-year]");
  if (year) year.textContent = String(new Date().getFullYear());
})();

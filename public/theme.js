// Loaded as a blocking script in the head, after the theme-color meta, so the wrong theme never flashes.
// A separate file because the production CSP forbids inline scripts. Storage may be blocked.
(() => {
  const device = matchMedia("(prefers-color-scheme: dark)");
  let choice = "auto";
  try {
    const saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") choice = saved;
  } catch {}
  const apply = () => {
    const dark = choice === "dark" || (choice === "auto" && device.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const header = document.querySelector("header");
    document.querySelector('meta[name="theme-color"]').content = header ? getComputedStyle(header).backgroundColor : dark ? "#12151a" : "#ffffff";
  };
  device.addEventListener("change", apply);
  apply();
  window.theme = {
    get: () => choice,
    set: (next) => {
      choice = next;
      try { localStorage.setItem("theme", next); } catch {}
      apply();
    },
    apply,
  };
})();

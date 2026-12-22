// Test helpers injected into the browser while running the TEST onboardings.
window.__sleep = (ms) => new Promise((r) => setTimeout(r, ms));
window.__setv = (el, v) => {
  const p = Object.getPrototypeOf(el);
  Object.getOwnPropertyDescriptor(p, "value").set.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
window.__card = () => document.querySelector("h2")?.closest(".rounded-2xl");
window.__text = () => (__card()?.innerText ?? "").slice(0, 1200);
window.__fillByLabel = (map) => {
  const card = __card();
  const out = [];
  card.querySelectorAll("label").forEach((l) => {
    const id = l.getAttribute("for");
    if (!id) return;
    const el = document.getElementById(id);
    const txt = l.textContent.replace("(optional)", "").trim().toLowerCase();
    for (const [k, v] of Object.entries(map)) {
      if (txt.startsWith(k.toLowerCase()) && el && !el.dataset.done) {
        __setv(el, v);
        el.dataset.done = 1;
        out.push(txt);
        break;
      }
    }
  });
  return out;
};
window.__pick = (t) => {
  const b = [...__card().querySelectorAll("button")].find((b) => b.textContent.trim() === t);
  b?.click();
  return !!b;
};
window.__note = (v) => {
  const n = __card().querySelector("#notes");
  if (n) __setv(n, v);
};
window.__group = async (rows, startIndex = 0) => {
  const add = () => [...__card().querySelectorAll("button")].find((b) => /Add another/.test(b.textContent));
  for (let i = 1; i < rows.length; i++) {
    add().click();
    await __sleep(200);
  }
  const ins = [...__card().querySelectorAll("input:not(#notes):not([type=checkbox]), textarea")].slice(startIndex);
  rows.flat().forEach((v, i) => {
    if (ins[i] && v != null) __setv(ins[i], v);
  });
  return ins.length;
};
window.__tick = () => {
  const cb = __card().querySelector("input[type=checkbox]");
  if (cb && !cb.checked) cb.click();
};
window.__step = async (fn) => {
  const before = __card().querySelector("h2").textContent;
  if (fn) await fn();
  await __sleep(150);
  __tick();
  await __sleep(100);
  const b = [...__card().querySelectorAll("button")].find((b) => /Submit|Approve|granted/.test(b.textContent));
  b.click();
  for (let i = 0; i < 24; i++) {
    await __sleep(500);
    const h = __card()?.querySelector("h2")?.textContent;
    if (h !== before) break;
  }
  return { done: before, next: __card()?.querySelector("h2")?.textContent, err: [...__card().querySelectorAll(".text-danger")].map((e) => e.textContent).slice(0, 3) };
};
"helpers loaded";

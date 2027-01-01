// The list of shared reports: a pitch that filters by position, and columns that sort.
// Without this script the page is still a complete list, newest first.
import { LINES, SPOTS, svg } from "./report.js";
import { el } from "./dom.js";

const players = [...document.querySelectorAll("#players tbody tr")];
const map = document.getElementById("map"), shown = document.getElementById("shown");
const count = (n) => `${n} ${n === 1 ? "report" : "reports"}`;
let chosen = null;

// Ages were right on the day the page was made.
for (const cell of document.querySelectorAll("[data-born]")) {
  const [year, month, date] = cell.dataset.born.split("-").map(Number), now = new Date();
  const before = now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < date);
  cell.dataset.sort = cell.textContent = now.getFullYear() - year - (before ? 1 : 0);
}

/* Filter */

const spots = new Map();
function choose(position) {
  chosen = position === chosen ? null : position;
  for (const row of players) row.hidden = chosen !== null && row.dataset.position !== chosen;
  for (const [name, spot] of spots) spot.setAttribute("aria-pressed", String(name === chosen));
  const all = el("button", { type: "button" }, "Show all");
  all.addEventListener("click", () => { const spot = spots.get(chosen); choose(chosen); spot.focus(); });
  shown.replaceChildren(el("p", {}, chosen ? `${chosen}: ${count(players.filter((r) => !r.hidden).length)}` : count(players.length)), ...(chosen ? [all] : []));
}

if (players.length) {
  const box = svg("svg", { viewBox: "-1 -1 122 82", role: "group", "aria-label": "Players by position, attacking left to right" });
  box.append(svg("path", { class: "lines", d: LINES }), svg("circle", { class: "lines", cx: 60, cy: 40, r: 10 }));
  for (const [name, [short, x, y]] of Object.entries(SPOTS)) {
    const n = players.filter((row) => row.dataset.position === name).length;
    if (!n) continue;
    const spot = svg("g", { class: "spot", role: "button", tabindex: 0, "aria-label": `${name}, ${count(n)}` });
    spot.append(svg("circle", { cx: x, cy: y, r: 8 }), svg("text", { x, y: y - 1.4 }, short), svg("text", { class: "count", x, y: y + 3.8 }, String(n)));
    spot.addEventListener("click", () => choose(name));
    spot.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(name); } });
    spots.set(name, spot);
    box.append(spot);
  }
  map.append(box, el("figcaption", {}, "Choose a position to see only those players."));
  choose(null);
}

/* Sort */

for (const [i, head] of [...document.querySelectorAll("#players thead th")].entries()) {
  if (head.classList.contains("closest")) continue;
  const words = !head.classList.contains("figure"), button = el("button", { type: "button" }, head.textContent);
  const arrow = el("span", { "aria-hidden": "true" });
  button.append(arrow);
  button.addEventListener("click", () => {
    const old = head.getAttribute("aria-sort");
    // Names start at A and figures at the highest.
    const up = old ? old === "descending" : words;
    for (const other of document.querySelectorAll("#players thead th")) { other.removeAttribute("aria-sort"); other.querySelector("span")?.replaceChildren(); }
    head.setAttribute("aria-sort", up ? "ascending" : "descending");
    arrow.textContent = up ? " ▲" : " ▼";
    const key = (row) => row.children[i].dataset.sort;
    players.sort((a, b) => {
      if (!key(a) || !key(b)) return !key(a) - !key(b); // Unknown figures go last either way.
      return (words ? key(a).localeCompare(key(b)) : key(a) - key(b)) * (up ? 1 : -1);
    });
    document.querySelector("#players tbody").append(...players);
  });
  head.replaceChildren(button);
}

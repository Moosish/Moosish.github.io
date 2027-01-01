// Draws a report as an interactive BI view. It only reads the report; editing is in app.js.
import { el, sourceLink } from "./dom.js";

const lines = (text) => String(text ?? "").split("\n").map((l) => l.replace(/^\s*[-*•]\s+/, "").trim()).filter(Boolean);
const rows = (text, width) => lines(text).map((l) => l.split("|").map((c) => c.trim())).filter((r) => r.length === width);
const day = (iso) => new Date(`${iso}T12:00`);
const shortDate = (date) => date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
const readable = (text) => String(text).replace(/\b\d{4}-\d\d-\d\d\b/g, (d) => shortDate(day(d)));
const round = (n) => Math.round(n * 100) / 100;
const numeric = (text) => (/^\d+(\.\d+)?$/.test(text) ? Number(text) : null);

function age(born) {
  const from = day(born), now = new Date();
  const before = now.getMonth() < from.getMonth() || (now.getMonth() === from.getMonth() && now.getDate() < from.getDate());
  return now.getFullYear() - from.getFullYear() - (before ? 1 : 0);
}

// What the "Focus" control shows: percentile groups and rating fields.
const FOCUS = {
  Attack: { groups: ["Scoring", "Creating"], ratings: ["finishing", "chance_creation"] },
  Possession: { groups: ["Passing", "Carrying"], ratings: ["passing", "dribbling", "distribution"] },
  "Defence and physical": {
    groups: ["Defending", "Physical", "Goalkeeping", "Other"],
    ratings: ["aerial", "defending", "pace", "durability", "shot_stopping", "handling", "command_of_area"],
  },
};

/* The pitch: where the player lines up, attacking from left to right */

export const SPOTS = {
  Goalkeeper: ["GK", 9, 40], "Centre-back": ["CB", 25, 40], "Right-back": ["RB", 30, 67], "Left-back": ["LB", 30, 13],
  "Wing-back": ["WB", 45, 67], "Defensive midfielder": ["DM", 43, 40], "Central midfielder": ["CM", 60, 40],
  "Right midfielder": ["RM", 64, 67], "Left midfielder": ["LM", 64, 13], "Attacking midfielder": ["AM", 77, 40],
  "Right winger": ["RW", 95, 67], "Left winger": ["LW", 95, 13], "Second striker": ["SS", 92, 40], Striker: ["ST", 107, 40],
};
export const LINES = "M0 0H120V80H0ZM60 0V80M0 18H18V62H0M120 18H102V62H120M0 30H6V50H0M120 30H114V50H120M18 32A10 10 0 0 1 18 48M102 32A10 10 0 0 0 102 48";
export const svg = (tag, attributes, text) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text) node.textContent = text;
  return node;
};
const simple = (name) => name.toLowerCase().replaceAll("-", " ").replaceAll("center", "centre");

function pitch(position, others) {
  let rest = simple(others ?? "");
  const also = [];
  for (const name of Object.keys(SPOTS)) { // "Second striker" comes before "Striker", which it contains.
    if (name !== position && rest.includes(simple(name))) also.push(name);
    rest = rest.replaceAll(simple(name), "");
  }
  const box = svg("svg", { viewBox: "-1 -1 122 82", role: "img", "aria-label": `Pitch map, attacking left to right. ${[position, ...also].filter(Boolean).join(", ")}` });
  box.append(
    svg("path", { class: "lines", d: LINES }),
    svg("circle", { class: "lines", cx: 60, cy: 40, r: 10 }));
  for (const name of [...also, position]) {
    const [short, x, y] = SPOTS[name] ?? [];
    if (!short) continue;
    const spot = svg("g", { class: name === position ? "spot main" : "spot" });
    spot.append(svg("circle", { cx: x, cy: y, r: name === position ? 7.5 : 6 }), svg("text", { x, y }, short));
    box.append(spot);
  }
  return box;
}

/* Tooltips: one shared box, for the pointer and the keyboard alike */

const tip = el("div", { className: "bi-tip", hidden: true, role: "tooltip" });
document.body.append(tip);
function showTip(event) {
  const mark = event.target.closest?.("[data-tip]");
  if (!mark) { tip.hidden = true; return; }
  const [value, ...rest] = mark.dataset.tip.split("\n");
  tip.replaceChildren(el("b", {}, value), ...rest.map((r) => el("div", {}, r)));
  tip.hidden = false;
  const box = mark.getBoundingClientRect();
  const x = event.type === "focusin" ? box.left + box.width / 2 : event.clientX;
  tip.style.left = `${Math.min(Math.max(8, x - tip.offsetWidth / 2), innerWidth - tip.offsetWidth - 8)}px`;
  tip.style.top = `${box.top - tip.offsetHeight - 8 < 0 ? box.bottom + 8 : box.top - tip.offsetHeight - 8}px`;
}
for (const type of ["pointermove", "focusin"]) document.addEventListener(type, showTip);
document.addEventListener("scroll", () => { tip.hidden = true; }, true);
function hint(node, ...text) {
  node.dataset.tip = text.filter(Boolean).join("\n");
  node.tabIndex = 0;
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", text.filter(Boolean).join(", "));
  return node;
}

function stage(progress) {
  // The second set of topics depends on the position, so the total is not known at first.
  if (!progress?.total) return "Starting";
  return `${progress.done} ${progress.done === 1 ? "topic" : "topics"} researched, ${progress.done < progress.total ? `${progress.total - progress.done} under way` : "working through the findings"}`;
}
function stopButton(view) {
  const button = el("button", { type: "button" }, "Stop");
  button.addEventListener("click", view.onStop);
  return button;
}

/**
 * view: { shared (true on the website, where nothing can be changed), roleTypes (role name -> description), role (what the position's report centres on, from roles.py), updated (when the data was gathered), snapshots, heatmaps (site -> address), running, focus,
 *         onFocus(name), onAsk(message), onStop(), progress: {total, done} | null }
 */
export function renderReport(report, sections, view) {
  const has = (...ids) => ids.some((id) => report[id] != null);
  if (!has("name", "key_finding")) {
    return el("div", { className: "blank" }, el("div", { className: "pitch", "aria-hidden": "true" }, pitch()), el("h2", {}, view.running ? `Researching ${view.progress?.player ?? "the player"}` : "No report yet"),
      el("p", { role: "status" }, view.running ? stage(view.progress) : "Give the agent a player's name in the chat and the finished report will appear here."),
      view.running ? stopButton(view) : null);
  }
  const fields = new Map(sections.flatMap((s) => s.fields.map((f) => [f.id, f])));
  const { role } = view;

  // Sources are numbered in the order the report first cites them.
  const numbers = new Map(); // Page address -> { n, source }
  const cite = (...ids) => {
    const cited = new Map(ids.flatMap((id) => report._sources?.[id] ?? []).map((s) => [s.url || s.site, s]));
    if (!cited.size) return null;
    for (const [key, source] of cited) if (!numbers.has(key)) numbers.set(key, { n: numbers.size + 1, source });
    const marks = [...cited.keys()].map((key) => numbers.get(key)).sort((a, b) => a.n - b.n).map(({ n, source }) => {
      const link = el("a", { href: `#source-${n}`, title: source.site, "aria-label": `Source ${n}, ${source.site}` }, String(n));
      link.addEventListener("click", () => { document.getElementById("source-list-box").open = true; });
      return link;
    });
    return el("sup", { className: "cite" }, ...marks.flatMap((m, i) => (i ? [" ", m] : [m])));
  };

  const notes = new Map(rows(report.chart_notes, 3).map(([id, takeaway, text]) => [id, { takeaway, text }]));
  // A panel: the takeaway (or the question, until one is written), the chart, then the explanation.
  const panel = (id, question, chart, { wide = false, sources = [], after = null } = {}) => {
    if (!chart) return null;
    const note = notes.get(id);
    return el("section", { className: `panel-bi${wide ? " wide" : ""}`, id: `panel-${id}` },
      el("h2", {}, note?.takeaway || question, cite(...sources)),
      el("div", { className: "chart-area" }, chart),
      note ? el("p", { className: "explain" }, note.text) : null, after?.());
  };
  const list = (id, title) => (has(id) ? el("div", { className: "points" }, el("h3", {}, title, cite(id)),
    el("ul", {}, ...lines(report[id]).map((l) => el("li", {}, l)))) : null);
  const text = (id, title) => (has(id) ? el("div", { className: "points" }, el("h3", {}, title, cite(id)),
    ...lines(report[id]).map((l) => el("p", {}, l))) : null);
  const key = (...items) => el("div", { className: "key" }, ...items.filter(Boolean).map(([cls, label]) => el("span", { className: cls }, label)));

  /* Header */

  const days = view.updated ? Math.floor((Date.now() / 1000 - view.updated) / 86400) : 0;
  const stamp = new Date((view.updated ?? Date.now() / 1000) * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const state = view.running ? ["busy", view.progress?.total ? stage(view.progress) : "Updating now"] : days >= 7 ? ["old", `${days} days old`] : ["live", days ? `${days} ${days === 1 ? "day" : "days"} old` : "Under a day old"];
  const upgrade = !view.shared && !view.running && !has("key_finding", "overview", "chart_notes");
  const refresh = el("button", { type: "button", className: upgrade || days >= 7 ? "primary" : "", disabled: view.running }, upgrade ? "Rebuild report" : "Refresh data");
  refresh.addEventListener("click", () => view.onAsk(upgrade
    ? "Rebuild this report in the current format. Research whatever is missing first."
    : `Refresh this report with the latest data.${has("role_fit") ? "" : " Also fill in role_fit, which is blank."}${has("season_stats") ? "" : " Also fill in season_stats, which is blank."}`));
  const focus = el("div", { className: "segmented", role: "group", "aria-label": "Show" }, ...["All", ...Object.keys(FOCUS)].map((name) => {
    const button = el("button", { type: "button", "aria-pressed": String(name === view.focus) }, name);
    button.addEventListener("click", () => view.onFocus(name));
    return button;
  }));

  const facts = [
    ["Age", has("date_of_birth") ? String(age(report.date_of_birth)) : null, "date_of_birth"],
    ["Nationality", report.nationality, "nationality"], ["Height", has("height_cm") ? `${report.height_cm} cm` : null, "height_cm"],
    ["Foot", report.foot, "foot"], ["International", report.international, "international"],
  ].filter(([, value]) => value != null);

  const matched = rows(report.role_fit, 3);
  const closest = ["Strong", "Good"].map((level) => matched.filter((r) => r[1] === level).map((r) => r[0])).find((names) => names.length)?.slice(0, 2) ?? [];
  const header = el("header", { className: "hero" },
    el("div", { className: "hero-text" },
      el("div", { className: "freshness" }, el("span", { className: `status ${state[0]}` }, state[1]), el("span", {}, `Data as of ${stamp}`), view.running ? stopButton(view) : view.shared ? null : refresh),
      el("h1", {}, report.name || "Player"),
      el("p", { className: "hero-sub" }, [report.club, report.competition, report.season].filter(Boolean).join(", ")),
      el("dl", { className: "facts" }, ...facts.map(([label, value, id]) => el("div", {}, el("dt", {}, label), el("dd", {}, value, cite(id)))))),
    has("position") ? el("figure", { className: "pitch" }, pitch(report.position, report.other_positions),
      el("figcaption", {}, el("b", {}, report.position), cite("position"), has("other_positions") ? ` Also ${report.other_positions.toLowerCase()}` : null, cite("other_positions"),
        closest.length ? el("div", { className: "closest" }, closest.length > 1 ? "Closest roles " : "Closest role ", el("b", {}, closest.join(", "))) : null)) : null);

  // The two ends of the percentile chart, straight from the data.
  const ranked = rows(report.percentiles, 4).filter((r) => role.groups.includes(r[0])).sort((a, b) => b[2] - a[2]);
  const ends = ranked.length > 1 ? el("dl", { className: "extremes" }, ...[["Highest percentile", ranked[0]], ["Lowest percentile", ranked.at(-1)]].map(([label, r]) =>
    el("div", {}, el("dt", {}, `${label}, ${r[1].toLowerCase()}`), el("dd", {}, r[2])))) : null;

  const lead = el("section", { className: "finding" },
    el("h2", {}, report.key_finding || "The written analysis has not been added yet"),
    el("div", {}, upgrade ? el("p", {}, "This report was made in an earlier format. Rebuild it to add the analysis.") : null,
      has("overview") ? el("p", {}, report.overview) : null, ends));

  /* Season figures, each with a rate or context, and the change since the last refresh */

  const now = view.snapshots.at(-1)?.data, before = view.snapshots.at(-2);
  const sameSeason = before && now && before.data.season === now.season && before.data.competition === now.competition;
  const per90 = (id) => (report.minutes >= 90 && has(id) ? `${round((report[id] * 90) / report.minutes)} per 90` : null);
  const names = {
    minutes: ["Minutes", has("appearances") ? `${report.appearances} games${report.starts <= report.appearances ? `, ${report.starts} starts` : ""}` : null],
    clean_sheets: ["Clean sheets", has("appearances") ? `in ${report.appearances} games` : null],
    goals: ["Goals", per90("goals")], assists: ["Assists", per90("assists")],
    xg: ["Expected goals", per90("xg")], xa: ["Expected assists", per90("xa")], average_rating: ["FotMob rating", null],
  };
  // A statistic's rate per 90: the published one, or worked out from the total and the minutes.
  const isShare = (name) => /\b(rate|ratio|accuracy|average|percent\w*)\b|%/i.test(name);
  const rateOf = (r) => {
    const { minutes } = report;
    if (r[3] !== "-") return { text: r[3], n: numeric(r[3].replace("+", "")), worked: false };
    if (!(minutes >= 90) || numeric(r[2]) == null || isShare(r[1])) return { text: "-", n: null, worked: false };
    const n = round((r[2] * 90) / minutes);
    return { text: String(n), n, worked: true };
  };
  const stats = rows(report.stat_lines, 4);
  const find = (list, patterns) => patterns.map((p) => list.find((r) => new RegExp(p, "i").test(r[1]))).find(Boolean);
  // Success rates may come as 70.5 without a sign, so the name decides.
  const amount = (r) => (r[2] === "-" ? r[3] : isShare(r[1]) && !r[2].includes("%") ? `${r[2]}%` : r[2]);
  const statTile = ({ label, match }) => {
    const r = find(stats, match);
    if (!r) return null;
    const rate = rateOf(r);
    const context = r[2] === "-" ? "per 90" : isShare(r[1]) ? "success rate" : rate.text !== "-" ? `${rate.text} per 90` : null;
    return el("div", { className: "kpi" }, el("span", {}, label), el("strong", {}, amount(r)), context ? el("small", {}, context) : null);
  };
  const tiles = role.tiles.map((t) => (typeof t === "string" ? (has(t) ? [t, ...names[t]] : null) : t)).filter(Boolean);
  const kpis = tiles.length ? el("section", { className: "kpis", "aria-label": "Season figures" }, ...tiles.map((tile) => {
    if (!Array.isArray(tile)) return statTile(tile);
    const [id, label, context] = tile;
    const change = sameSeason && before.data[id] != null ? round(report[id] - before.data[id]) : 0;
    return el("div", { className: "kpi" }, el("span", {}, label, cite(id)), el("strong", {}, report[id].toLocaleString()),
      context ? el("small", {}, context) : null,
      change ? el("small", { className: "delta" }, `${change > 0 ? "▲ +" : "▼ "}${change} since ${shortDate(new Date(before.ts * 1000))}`) : null);
  }).filter(Boolean)) : null;

  // Anything else that a refresh changed.
  const LABELS = ["club", "market_value"];
  const moved = before ? LABELS.filter((id) => has(id) && before.data[id] != null && before.data[id] !== report[id]) : [];
  const changes = moved.length ? el("p", { className: "banner" }, el("b", {}, `Changed since ${shortDate(new Date(before.ts * 1000))}: `),
    moved.map((id) => `${fields.get(id).label.toLowerCase()} from ${before.data[id]} to ${report[id]}`).join("; "), ".") : null;

  /* Percentiles, drawn from the median so strengths go right and weaknesses go left */

  // "All" means everything that matters in the position. The other choices reach the rest.
  const inFocus = (kind, value) => (view.focus === "All" ? role : FOCUS[view.focus])[kind].includes(value);
  const nothing = () => el("p", { className: "muted" }, `No data for ${view.focus.toLowerCase()}.`);
  const peers = () => {
    const ranks = rows(report.percentiles, 4).filter((r) => inFocus("groups", r[0])).sort((a, b) => b[2] - a[2]);
    if (!ranks.length) return has("percentiles") ? nothing() : null;
    return el("div", {}, key(["above", "Above median"], ["below", "Below median"]),
      el("div", { className: "peer-axis", "aria-hidden": "true" }, el("span"), el("div", {}, el("span", {}, "0"), el("span", {}, "Median"), el("span", {}, "100"))),
      ...ranks.map(([group, name, rank, value]) => {
        const p = Number(rank);
        const bar = el("i", { className: p >= 50 ? "above" : "below" });
        bar.style.left = `${Math.min(p, 50)}%`;
        bar.style.width = `${Math.abs(p - 50)}%`;
        const label = el("b", {}, rank);
        label.style.left = `${p}%`;
        label.className = p >= 50 ? "right" : "left";
        const row = el("div", { className: "peer" }, el("span", {}, name), el("div", { className: "peer-lane" }, bar, label));
        return hint(row, `Percentile ${rank}`, `${name}${value !== "-" ? `: ${value}` : ""}`, group);
      }),
      el("p", { className: "muted" }, `Percentile rank against ${(report.percentile_basis || "players in the same position").replace(/^(compared (with|to|against)|against|vs\.?)\s+/i, "").replace(/\.$/, "")}.`));
  };

  /* Ratings, with the evidence on hover and in the table */

  const ratings = () => {
    const evidence = lines([report.attributes_notes, report.goalkeeping_notes].filter(Boolean).join("\n"));
    const rated = sections.filter((s) => s.id === "attributes" || (role.id === "goalkeeper" && s.id === "goalkeeping")).flatMap((s) => s.fields)
      .filter((f) => f.type === "rating" && has(f.id) && inFocus("ratings", f.id));
    if (!rated.length) return sections.some((s) => s.id === "attributes" && s.fields.some((f) => f.type === "rating" && has(f.id))) ? nothing() : null;
    const why = (f) => (evidence.find((l) => l.toLowerCase().startsWith(f.label.split(" ")[0].toLowerCase())) ?? "")
      .replace(/^[^:]*:\s*/, "").replace(/^(?:rated\s+)?\d+(?:\/10)?\s*[-–:.]\s+/i, "");
    return el("div", {},
      ...rated.sort((a, b) => report[b.id] - report[a.id]).map((f) => {
        const bar = el("i", { className: "above" });
        bar.style.width = `${report[f.id] * 10}%`;
        return hint(el("div", { className: "rating-row" }, el("span", {}, f.label), el("div", { className: "rating-lane" }, bar), el("b", {}, String(report[f.id]))),
          `${report[f.id]} out of 10`, f.label);
      }),
      el("details", {}, el("summary", {}, "Evidence for each rating"),
        el("dl", { className: "evidence" }, ...rated.map((f) => el("div", {}, el("dt", {}, `${f.label}, ${report[f.id]}`), el("dd", {}, why(f) || "No note recorded."))))),
      el("p", { className: "muted" }, "The agent's own ratings, where 5 is average for the position in Europe's top five leagues."));
  };

  /* Output against expectation */

  const output = () => {
    const pairs = [["Goals", "goals", "xg", "xG"], ["Assists", "assists", "xa", "xA"]].filter(([, a, b]) => has(a) && has(b));
    if (!pairs.length) return null;
    const top = Math.max(1, ...pairs.flatMap(([, a, b]) => [report[a], report[b]])) * 1.08;
    return el("div", {}, key(["above", "Actual"], ["model", "Expected"]), ...pairs.map(([label, actual, model, short]) => {
      const a = (report[actual] / top) * 100, m = (report[model] / top) * 100, gap = round(report[actual] - report[model]);
      const link = el("i", { className: "link" }), dotA = el("i", { className: "dot actual" }), dotM = el("i", { className: "dot model" });
      link.style.left = `${Math.min(a, m)}%`;
      link.style.width = `${Math.abs(a - m)}%`;
      dotA.style.left = `${a}%`;
      dotM.style.left = `${m}%`;
      return hint(el("div", { className: "dumbbell" }, el("div", {}, el("b", {}, label), ` ${report[actual]} from ${report[model]} ${short}`),
        el("div", { className: "lane" }, link, dotM, dotA)), `${gap > 0 ? "+" : ""}${gap} against expectation`, `${label}: ${report[actual]} actual, ${report[model]} expected`);
    }));
  };

  /* Seasons: goals and assists per league season, oldest first */

  const seasons = () => {
    const past = rows(report.season_history, 5).reverse();
    const short = (s) => String(s).replace(/^(\d{4})\s*[/–-]\s*(?:\d\d)?(\d\d)$/, "$1/$2");
    if (has("season", "appearances") && report.season && !past.some((r) => short(r[0]) === short(report.season))) {
      past.push([report.season, report.club ?? "", String(report.appearances ?? "-"), String(report.goals ?? "-"), String(report.assists ?? "-"), true]);
    } else if (past.length) past.at(-1)[5] = short(past.at(-1)[0]) === short(report.season);
    if (past.length < 2) return null;
    const years = past.map((r) => parseInt(r[0], 10)).filter(Boolean);
    const gaps = Array.from({ length: Math.max(...years) - Math.min(...years) }, (_, i) => Math.min(...years) + i)
      .filter((y) => !years.includes(y)).map((y) => `${y}/${String(y + 1).slice(2)}`);
    const games = role.seasons === "games"; // Goals say little about a defender or a goalkeeper.
    const top = Math.max(1, ...past.flatMap((r) => (games ? [numeric(r[2]) ?? 0] : [numeric(r[3]) ?? 0, numeric(r[4]) ?? 0])));
    return el("div", {}, games ? key(["above", "League games"]) : key(["above", "Goals"], ["second", "Assists"]),
      el("div", { className: "columns" }, ...past.map(([season, club, apps, goals, assists, current]) => {
        const column = (value, cls) => {
          const n = numeric(value), bar = el("i", { className: cls });
          bar.style.height = n ? `${(n / top) * 100}px` : "0";
          return el("div", {}, el("b", {}, n == null ? "–" : String(n)), bar);
        };
        return hint(el("div", { className: "season" }, el("div", { className: "bars-pair" }, ...(games ? [column(apps, "above")] : [column(goals, "above"), column(assists, "second")])),
          el("span", {}, short(season)), el("small", {}, games ? (current ? "so far" : club) : `${apps} games${current ? " so far" : ""}`)),
        ...(games ? [`${apps} league games${current ? " so far" : ""}`, `${short(season)}, ${club}`] : [`${goals} goals, ${assists} assists`, `${short(season)}, ${club}`, `${apps} league games${current ? " so far" : ""}`]));
      })),
      el("p", { className: "muted" }, `${gaps.length ? `No figures found for ${gaps.join(", ")}. ` : ""}League totals as the linked pages report them. Some pages count cup matches.`));
  };

  /* Changes: the same statistics season by season, each from one site */

  const changed = () => {
    const list = (report._changes ?? []).slice(0, 9);
    if (!list.length) return null;
    const show = (value, unit) => `${value}${unit === "%" ? "%" : ""}`;
    const units = (unit) => (unit === "per 90" ? " per 90" : "");
    return el("div", { className: "changes" }, ...list.map(({ name, unit, points, since, gap, percent, small, direction }) => {
      const top = Math.max(...points.map((p) => p.value)) || 1;
      const bars = points.slice(-4).map((p, i, all) => {
        const bar = el("i", { className: i === all.length - 1 ? "above" : "past" });
        bar.style.height = `${Math.max(0, p.value / top) * 34}px`;
        return hint(el("div", { className: "change-season" }, el("b", {}, show(p.value, unit)), bar, el("small", {}, p.season)),
          `${show(p.value, unit)}${units(unit)}`, `${name}, ${p.season}`, p.small && "Under 450 minutes");
      });
      const size = percent != null ? `${Math.abs(percent)}%` : `${Math.abs(gap)}${unit === "%" ? " points" : ""}`;
      return el("div", { className: "change" },
        el("div", {}, el("h3", {}, name), el("small", {}, unit === "per 90" ? "per 90 minutes" : unit === "%" ? "success rate" : "season average")),
        el("div", { className: "change-seasons" }, ...bars),
        el("div", { className: "change-size" }, el("b", {}, direction === "level" ? "Level" : `${direction === "up" ? "▲ Up" : "▼ Down"} ${size}`),
          el("small", {}, small ? `on ${since}, few minutes` : `on ${since}`)));
    }), el("p", { className: "muted" }, "League games only. Each statistic comes from one site throughout, because sites count differently. A rise or fall is not always better or worse."));
  };

  /* Availability: every dated injury on one time axis */

  const availability = () => {
    const today = new Date();
    const log = rows(report.injury_log, 4).map(([name, from, to, missed]) => ({ name, from: day(from), to: to === "ongoing" ? today : day(to), open: to === "ongoing", missed }))
      .filter((i) => !Number.isNaN(+i.from) && !Number.isNaN(+i.to)).sort((a, b) => a.from - b.from);
    if (!log.length) return null;
    const start = new Date(log[0].from.getFullYear(), 0, 1), span = today - start || 1;
    const at = (date) => ((date - start) / span) * 100;
    const length = (i) => Math.max(1, Math.round((i.to - i.from) / 864e5));
    const years = Array.from({ length: today.getFullYear() - start.getFullYear() + 1 }, (_, i) => start.getFullYear() + i);
    const step = Math.ceil(years.length / 6);
    return el("div", { className: "timeline" }, ...log.map((i) => {
      const bar = el("i", { className: i.open ? "below open" : "below" });
      bar.style.left = `${at(i.from)}%`;
      bar.style.width = `max(5px, ${at(i.to) - at(i.from)}%)`;
      return hint(el("div", { className: "injury" }, el("span", {}, i.name), el("div", { className: "lane" }, bar), el("b", {}, `${length(i)} d`)),
        `${length(i)} days${i.open ? " so far" : ""}`, i.name, `${shortDate(i.from)} to ${i.open ? "now" : shortDate(i.to)}`, i.missed !== "-" && `${i.missed} games missed`);
    }), el("div", { className: "injury years", "aria-hidden": "true" }, el("span"), el("div", { className: "lane" }, ...years.filter((_, i) => i % step === 0).map((y) => {
      const label = el("span", {}, String(y));
      label.style.left = `${at(new Date(y, 0, 1))}%`;
      return label;
    })), el("b")));
  };

  /* Recent matches: each rating on a scale from 3 to 10 */

  const matches = () => {
    const log = rows(report.match_log, 7).slice(0, 8);
    if (!log.length) return null;
    const rated = log.some((m) => numeric(m[6]) != null);
    return el("div", {}, ...log.map(([date, opponent, score, minutes, goals, assists, rating]) => {
      const n = numeric(rating);
      const lane = el("div", { className: rated ? "lane" : "" });
      if (n != null) {
        const dot = el("i", { className: "dot actual" });
        dot.style.left = `${Math.min(100, Math.max(0, ((n - 3) / 7) * 100))}%`;
        lane.append(dot);
      } else if (!rated) lane.append(minutes === "-" ? "" : `${minutes} minutes`);
      const did = [[goals, "goal"], [assists, "assist"]].filter(([v]) => numeric(v)).map(([v, word]) => `${v} ${word}${v === "1" ? "" : "s"}`).join(", ");
      return hint(el("div", { className: "match" }, el("span", {}, opponent, el("small", {}, `${day(date).toLocaleDateString([], { day: "numeric", month: "short" })}${score === "-" ? "" : `, ${score}`}`)),
        lane, el("b", {}, n == null ? "–" : n.toFixed(1)), el("span", {}, did)),
      n == null ? opponent : `Rated ${rating}`, `${opponent}, ${shortDate(day(date))}`, score !== "-" && `Score ${score}`, minutes !== "-" && `${minutes} minutes`, did);
    }), rated ? el("p", { className: "muted" }, "Match ratings on a scale from 3 to 10.") : null);
  };

  /* Shot map: real counts for each area, on the attacking half */

  // Heatmaps exist only as drawings on these sites, so the report links to them.
  const heatmaps = () => {
    const links = Object.entries(view.heatmaps).map(([site, url]) => sourceLink({ site, url }));
    return links.length ? el("p", { className: "muted" }, "Touch heatmaps for each match are drawn on ", ...links.flatMap((a, i) => (i ? [" and ", a] : [a])), ".") : null;
  };

  const shots = () => {
    const zones = new Map(rows(report.shot_zones, 3).map(([name, taken, scored]) => [name, { taken: numeric(taken), scored: numeric(scored) }]));
    if (!zones.size) return null;
    const count = (n, word) => (n == null ? null : `${n} ${word}${n === 1 ? "" : "s"}`);
    const areas = [["Inside the box", "M18 0H62V18H18Z", 12], ["Outside the box", "M0 0H18V18H62V0H80V46H0Z", 28]].filter(([name]) => zones.has(name));
    const all = areas.reduce((sum, [name]) => sum + (zones.get(name).taken ?? 0), 0);
    const map = svg("svg", { viewBox: "-1 -4 82 51", class: "shot-map" });
    for (const [name, d, y] of areas) {
      const { taken, scored } = zones.get(name);
      const share = all && taken != null && areas.length === 2 ? taken / all : 0;
      const area = svg("g", {});
      area.append(svg("path", { class: "area", d, "fill-opacity": 0.08 + share * 0.42 }),
        svg("text", { class: "big", x: 40, y }, count(taken, "shot") ?? count(scored, "goal")),
        svg("text", { x: 40, y: y + 4.4 }, [taken != null && count(scored, "goal"), share ? `${Math.round(share * 100)}% of shots` : null].filter(Boolean).join(", ")));
      map.append(hint(area, count(taken, "shot") ?? count(scored, "goal"), name, taken != null && count(scored, "goal"), share && `${Math.round(share * 100)}% of shots`));
    }
    map.append(svg("path", { class: "lines", d: "M0 46V0H80V46ZM18 0V18H62V0M30 0V6H50V0M32 18A10 10 0 0 0 48 18M36 0V-3H44V0M30 46A10 10 0 0 1 50 46" }));
    const parts = ["Left foot", "Right foot", "Header"].filter((name) => zones.has(name)).map((name) => [name, zones.get(name)]);
    const measure = parts.some(([, z]) => z.scored != null) ? "scored" : "taken";
    const split = parts.filter(([, z]) => z[measure] != null).length > 1; // One part alone compares nothing.
    if (!areas.length && !split) return null;
    const top = Math.max(1, ...parts.map(([, z]) => z[measure] ?? 0));
    const known = areas.some(([name]) => zones.get(name).scored != null) ? areas.reduce((sum, [name]) => sum + zones.get(name).scored, 0) : null;
    return el("div", {}, areas.length ? map : null,
      split ? el("div", { className: "bar-list" }, el("h3", {}, measure === "scored" ? "Goals by body part" : "Shots by body part"), ...parts.map(([name, z]) =>
        barRow(name, z[measure], top, "above", [count(z.scored, "goal"), count(z.taken, "shot")].filter(Boolean).join(", ")))) : null,
      known != null && has("goals") && known < report.goals ? el("p", { className: "muted" }, `These areas account for ${known} of ${report.goals} league goals. Some sites leave out penalties.`) : null);
  };
  const barRow = (label, n, top, cls, detail) => {
    const bar = el("i", { className: cls });
    bar.style.width = n && top ? `${(n / top) * 100}%` : "0";
    return hint(el("div", { className: "bar-row" }, el("span", {}, label), el("div", {}, bar), el("b", {}, n == null ? "–" : String(n))), detail || String(n ?? "Unknown"), label);
  };

  /* Physical data: one group of bars per measure */

  const physical = () => {
    const mine = rows(report.physical, 4);
    if (!mine.length) return null;
    const unit = (name) => (name.includes("speed") ? "km/h" : name.includes("(km)") ? "km" : "");
    return el("div", {}, ...[...new Set(mine.map((r) => r[0]))].map((measure) => {
      const own = mine.filter((r) => r[0] === measure);
      // A bar on its own compares nothing, so a single figure is shown without one.
      const top = own.length > 1 ? Math.max(...own.map((r) => Number(r[1]))) : 0;
      const name = measure.replace(" (km)", "");
      return el("div", { className: "bar-list" }, el("h3", {}, name, unit(measure) ? el("small", {}, ` ${unit(measure)}`) : null),
        ...own.map(([, figure, season, competition]) =>
          barRow(`${competition === "-" ? "" : `${competition}, `}${season.replace(/^(\d{4})\/\d\d(\d\d)$/, "$1/$2")}`, Number(figure), top, "above", `${figure} ${unit(measure)}`.trim())));
    }));
  };

  /* The position's main actions per 90, and how often they succeed */

  const actions = () => {
    if (!role.actions) return null;
    const row = (r, n, top, text) => {
      const bar = el("i", { className: "above" });
      bar.style.width = `${Math.min(100, (n / top) * 100)}%`;
      return hint(el("div", { className: "bar-row" }, el("span", {}, r[1].replace(/\s*%$/, "")), el("div", {}, bar), el("b", {}, text)),
        text, r[1], r[2] !== "-" && !isShare(r[1]) && `${r[2]} this season`);
    };
    const counted = stats.filter((r) => !isShare(r[1]) && new RegExp(role.actions, "i").test(r[1])).map((r) => [r, rateOf(r).n]).filter(([, n]) => n != null).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const shares = stats.filter((r) => isShare(r[1]) && role.groups.includes(r[0])).map((r) => [r, parseFloat(r[2])]).filter(([, n]) => n >= 0 && n <= 100).sort((a, b) => b[1] - a[1]);
    if (counted.length < 2 && !shares.length) return null;
    const top = Math.max(...counted.map(([, n]) => n));
    return el("div", {},
      counted.length > 1 ? el("div", { className: "bar-list" }, el("h3", {}, "Per 90 minutes"), ...counted.map(([r, n]) => row(r, n, top, String(n)))) : null,
      shares.length ? el("div", { className: "bar-list" }, el("h3", {}, "Success rates"), ...shares.map(([r, n]) => row(r, n, 100, `${round(n)}%`))) : null);
  };

  /* Every other statistic, as a table */

  const statistics = () => {
    const cups = rows(report.competitions, 4);
    if (!stats.length && !cups.length) return null;
    let calculated = false;
    const cell = (text, tag = "td") => el(tag, tag === "th" ? { scope: "col", className: "num" } : { className: "num" }, text === "-" ? "–" : text);
    const tables = (list) => {
      const order = [...new Set([...role.groups, ...list.map((r) => r[0])])].filter((g) => list.some((r) => r[0] === g));
      return order.map((group) => el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, group), cell("Total", "th"), cell("Per 90", "th"))),
        el("tbody", {}, ...list.filter((r) => r[0] === group).map((r) => {
          const rate = rateOf(r);
          calculated ||= rate.worked;
          return el("tr", {}, el("td", {}, r[1]), cell(r[2]), rate.worked ? el("td", { className: "num worked" }, rate.text) : cell(rate.text));
        }))));
    };
    const main = tables(stats.filter((r) => inFocus("groups", r[0])));
    if (cups.length) main.push(el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Competition"), cell("Games", "th"), cell("Goals", "th"), cell("Assists", "th"))),
      el("tbody", {}, ...cups.map(([name, ...figures]) => el("tr", {}, el("td", {}, name), ...figures.map((f) => cell(f)))))));
    const rest = view.focus === "All" ? tables(stats.filter((r) => !role.groups.includes(r[0]))) : [];
    return el("div", {}, el("div", { className: "stat-tables" }, ...main),
      rest.length ? el("details", {}, el("summary", {}, `Statistics that matter less for a ${role.label}`), el("div", { className: "stat-tables" }, ...rest)) : null,
      calculated ? el("p", { className: "muted" }, `Per 90 figures in grey are calculated from the total and ${report.minutes.toLocaleString()} league minutes. The rest are as published.`) : null);
  };

  /* Market value over time */

  const value = () => {
    const points = rows(report.value_history, 2).map(([date, amount]) => ({ date: day(`${date}-15`), amount: Number(amount) })).sort((a, b) => a.date - b.date);
    // The line always runs to the current value, dashed where that comes from another source.
    const current = /^\s*€\s*(\d+(?:\.\d+)?)\s*(m|k)/i.exec(report.market_value ?? "");
    if (points.length > 1 && current) {
      const today = new Date((view.updated ?? Date.now() / 1000) * 1000);
      const amount = Number(current[1]) / (current[2].toLowerCase() === "k" ? 1000 : 1);
      const month = (d) => d.getFullYear() * 12 + d.getMonth();
      while (points.length && month(points.at(-1).date) >= month(today)) points.pop();
      const from = new Set((report._sources?.value_history ?? []).map((s) => s.site));
      points.push({ date: today, amount, now: true, bridged: !(report._sources?.market_value ?? []).some((s) => from.has(s.site)) });
    }
    const facts = el("dl", { className: "facts" }, ...[["Market value", "market_value"], ["Contract until", "contract_until"]].filter(([, id]) => has(id))
      .map(([label, id]) => el("div", {}, el("dt", {}, label), el("dd", {}, readable(report[id]), cite(id)))));
    if (points.length < 2) return has("market_value", "contract_until") ? facts : null;
    const W = 400, H = 130, top = Math.max(...points.map((p) => p.amount)) * 1.15;
    const span = points.at(-1).date - points[0].date || 1;
    const x = (p) => ((p.date - points[0].date) / span) * 100, y = (p) => 100 - (p.amount / top) * 100;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    const last = points.at(-1);
    const line = (list, cls) => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      node.setAttribute("points", list.map((p) => `${(x(p) / 100) * W},${(y(p) / 100) * H}`).join(" "));
      node.setAttribute("class", cls);
      svg.append(node);
    };
    line(last.bridged ? points.slice(0, -1) : points, "");
    if (last.bridged) line(points.slice(-2), "bridge");
    const labelled = new Set([points[0], last]);
    if (last.bridged && points.length > 2 && x(points.at(-2)) > 9 && x(points.at(-2)) < 80) labelled.add(points.at(-2));
    const years = [];
    for (let year = points[0].date.getFullYear() + 1; year <= last.date.getFullYear(); year++) {
      const label = el("span", { className: "year" }, String(year));
      const at = x({ date: new Date(year, 0, 1) });
      label.style.left = `${at}%`;
      if (at > 20 && at < 80) years.push(label);
    }
    return el("div", {}, facts, el("div", { className: "value-chart" }, svg, ...points.map((p) => {
      const dot = el("div", { className: "value-dot" }, el("i", { className: "dot actual" }), labelled.has(p) ? el("b", { className: p === last ? "end" : "" }, `€${p.amount}m`) : null);
      dot.style.left = `${x(p)}%`;
      dot.style.top = `${y(p)}%`;
      return hint(dot, `€${p.amount}m`, p.now ? `Current value, ${shortDate(p.date)}` : p.date.toLocaleDateString([], { month: "long", year: "numeric" }));
    })), el("div", { className: "value-axis muted" }, ...[points[0], last].map((p) => el("span", {}, p.date.toLocaleDateString([], { month: "short", year: "numeric" }))), ...years),
      el("p", { className: "muted" }, "Millions of euros, on a scale from zero.", cite("value_history"),
        last.bridged ? " The dashed line joins two sources, which may estimate value differently." : null));
  };

  /* Build in reading order, because the first citation of a source decides its number */

  const style = () => has("strengths", "weaknesses", "playing_style") ? el("section", { className: "panel-bi wide" },
    el("h2", {}, "Playing style"), has("playing_style") ? el("p", { className: "lead" }, lines(report.playing_style).join(" "), cite("playing_style")) : null,
    el("div", { className: "pair" }, list("strengths", "Strengths"), list("weaknesses", "Limitations"))) : null;
  // Two stacks, so that a short panel leaves no gap beside a tall one.
  /* Roles: how closely the profile matches each one, with the reason */

  const LEVELS = ["Weak", "Partial", "Good", "Strong"];
  const roleRows = rows(report.role_fit, 3).sort((a, b) => LEVELS.indexOf(b[1]) - LEVELS.indexOf(a[1]));
  const roleFit = () => {
    if (!roleRows.length) return view.shared || view.running || !has("key_finding") ? null : el("p", { className: "muted" }, "Refresh this report to see which roles the player matches.");
    return el("div", {}, ...roleRows.map(([name, level, why]) => {
      const steps = LEVELS.indexOf(level) + 1;
      return el("div", { className: "role" }, el("div", { className: "role-head" }, el("h3", {}, name), el("div", { className: "steps", "aria-hidden": "true" }, ...LEVELS.map((_, i) => el("i", { className: i < steps ? "above" : "" }))), el("b", {}, level)),
        view.roleTypes[name] ? el("p", { className: "muted" }, view.roleTypes[name]) : null, el("p", {}, why));
    }), el("p", { className: "muted" }, "The agent's reading of the data and published analysis, not a measured score."));
  };

  const makers = {
    roles: () => panel("roles", "Which roles does the profile match?", roleFit()),
    peers: () => panel("peers", "What stands out against peers?", peers(), { sources: ["percentiles", "percentile_basis"] }),
    output: () => panel("output", "Is the output real?", output()),
    shots: () => panel("shots", "Where do the shots come from?", shots(), { sources: ["shot_zones"] }),
    actions: () => panel("actions", role.actions_title, actions(), { sources: ["stat_lines"] }),
    physical: () => panel("physical", "What does the physical data show?", physical(), { sources: ["physical"] }),
    ratings: () => panel("ratings", "How good is each attribute?", ratings()),
    matches: () => panel("matches", "How have recent matches gone?", matches(), { sources: ["match_log"], after: heatmaps }),
    seasons: () => panel("seasons", "Is it a trend or a spike?", seasons(), { sources: ["season_history"] }),
    changes: () => panel("changes", "What has risen or fallen since earlier seasons?", changed(), { sources: ["season_stats"] }),
    availability: () => panel("availability", "How available has the player been?", availability() ?? (has("injury_history") ? el("p", { className: "muted" }, "No injuries with exact dates were found, so there is no timeline.") : null), { sources: ["injury_log"], after: () => list("injury_history", "Fitness notes") }),
    value: () => panel("value", "What is the market value?", value()),
  };
  const small = role.panels.map((id) => makers[id]()).filter(Boolean);
  // Split where the two columns come out closest in height, judged by how much each panel holds.
  const size = (node) => 150 + node.textContent.length / 2 + 30 * node.querySelectorAll(".peer, .rating-row, .bar-row, .role, .role p, .injury, .match, .dumbbell, .change, .change, .points li, .bar-list, tr").length
    + (node.querySelector(".columns, .value-chart") ? 170 : 0) + (node.querySelector(".shot-map") ? 330 : 0);
  const total = (list) => list.reduce((sum, node) => sum + size(node), 0);
  const uneven = (n) => Math.abs(total(small.slice(0, n)) - total(small.slice(n)));
  const half = small.map((_, i) => i + 1).reduce((best, n) => (uneven(n) < uneven(best) ? n : best), 1);
  const panels = [
    ...[small.slice(0, half), small.slice(half)].filter((s) => s.length).map((s) => el("div", { className: "stack" }, ...s)),
    panel("statistics", "What do the detailed statistics show?", statistics(), { wide: true, sources: ["stat_lines", "competitions"] }),
    style(),
  ].filter(Boolean);
  const moves = rows(report.transfers, 4);
  const context = has("transfers", "honours", "recent_form", "published_analysis", "career_history", "season_notes") ? el("section", { className: "panel-bi wide" },
    el("h2", {}, "Background"),
    el("div", { className: "pair" }, list("recent_form", "Recent form"), list("published_analysis", "Published analysis"), list("career_history", "Career"),
      moves.length ? el("div", { className: "points" }, el("h3", {}, "Transfers", cite("transfers")), el("table", {}, el("tbody", {}, ...moves.map(([date, from, to, fee]) =>
        el("tr", {}, el("td", {}, date.slice(0, 4)), el("td", {}, `${from} to ${to}`), el("td", { className: "num" }, fee === "-" ? "–" : fee)))))) : null,
      list("honours", "Honours"), list("season_notes", "Season notes"))) : null;

  /* How far the data can be trusted */

  const wanted = [...fields.values()].filter((f) => f.basis === "fact" && !["season_notes", "other_positions", "injury_history", "honours", ...role.unused].includes(f.id));
  const found = wanted.filter((f) => has(f.id));
  const meter = el("i", { className: "above" });
  meter.style.width = `${(found.length / wanted.length) * 100}%`;
  const gaps = list("data_gaps", "Gaps and disagreements"); // Its sources count too.
  const count = numbers.size;
  const missing = wanted.filter((f) => !has(f.id)).map((f) => f.label.split(",")[0]);
  const trust = el("section", { className: "panel-bi wide" }, 
    el("h2", {}, `${found.length} of ${wanted.length} facts found, from ${count} ${count === 1 ? "source" : "sources"}`),
    el("div", { className: "coverage", role: "img", "aria-label": `${found.length} of ${wanted.length} facts found` }, meter),
    has("confidence") ? el("p", {}, `${report.confidence} confidence in the data.`) : null,
    missing.length ? el("p", { className: "muted" }, `Not found: ${missing.join(", ")}.`) : null,
    gaps,
    el("details", { id: "source-list-box" }, el("summary", {}, `Show all ${count} sources`),
      el("ol", { className: "sources" }, ...[...numbers.values()].map(({ n, source }) =>
        el("li", { id: `source-${n}` }, `${source.site} `, source.url ? sourceLink(source, source.url) : null)))),
    el("p", { className: "muted" }, "An AI agent built this from public web pages. The attribute ratings and written analysis are its interpretation, and nobody watched the player for it. Check key facts before acting on them."));

  return el("div", { className: `bi${view.running ? " running" : ""}` }, header, lead, changes,
    el("div", { className: "controls" }, el("div", {}, "Show ", focus)), kpis,
    el("div", { className: "panels" }, ...panels, context, trust));
}

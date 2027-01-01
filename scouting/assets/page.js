// Draws a shared report. The data beside the page was saved when it was shared.
import { renderReport } from "./report.js";
import { el } from "./dom.js";

const view = document.getElementById("report-view");
let focus = "All";

function draw({ report, sections, ...rest }) {
  const label = view.contains(document.activeElement) && document.activeElement.textContent;
  view.replaceChildren(renderReport(report, sections, {
    ...rest, focus, running: false, progress: null, shared: true,
    onFocus: (name) => { focus = name; draw({ report, sections, ...rest }); },
  }));
  if (label) [...view.querySelectorAll("button")].find((b) => b.textContent === label)?.focus();
}

try {
  const response = await fetch("report.json");
  if (!response.ok) throw new Error(`report.json: ${response.status}`);
  draw(await response.json());
} catch (error) {
  console.error(error);
  view.replaceChildren(el("div", { className: "blank" }, el("h2", {}, "This report could not be loaded"), el("p", {}, "Reload the page to try again.")));
}

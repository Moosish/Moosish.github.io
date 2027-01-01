// Text always goes in as text nodes, so nothing the agent writes can become HTML.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

export function sourceLink({ site, url }, text = site) {
  return /^https?:\/\//.test(url)
    ? el("a", { href: url, target: "_blank", rel: "noreferrer", title: url }, text) : el("span", {}, text);
}

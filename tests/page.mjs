// Runs the calculator script from index.html against a minimal stand-in for the page, so the tests
// exercise the code engineers use, with no packages to install.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];

class El {
  constructor(tagName, id, value = "") {
    Object.assign(this, { tagName, id, value, style: {}, dataset: {}, attrs: {}, listeners: {}, children: [], html: "" });
    this.classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  }
  get innerHTML() { return this.html; }
  set innerHTML(v) { this.html = String(v); }
  get textContent() { return this.html.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(); }
  set textContent(v) { this.html = String(v); }
  getAttribute(n) { return this.attrs[n] ?? null; }
  setAttribute(n, v) { this.attrs[n] = v; }
  removeAttribute(n) { delete this.attrs[n]; }
  hasAttribute(n) { return n in this.attrs; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatchEvent(e) { (this.listeners[e.type] || []).forEach((fn) => fn(e)); }
  querySelectorAll(sel) { return sel === "button" ? this.children : []; }
  querySelector(sel) { const v = sel.match(/^\[data-v="(\w+)"\]$/); return (v && this.children.find((b) => b.dataset.v === v[1])) || new El("SPAN"); }
  click() { this.dispatchEvent({ type: "click", target: this }); }
  closest() { return { appendChild: (n) => { page.byId.set(n.id, n); n.remove = () => page.byId.delete(n.id); } }; }
}

let page;
export function openPage() {
  const byId = new Map();
  page = { byId };
  for (const [tag, name] of html.matchAll(/<(\w+)\b[^>]*\bid="[^"]+"[^>]*>/g)) {
    const el = new El(name.toUpperCase(), attr(tag, "id"), attr(tag, "value") ?? "");
    for (const a of ["min", "max"]) if (attr(tag, a) !== undefined) el[a] = attr(tag, a);
    for (const a of ["data-optional", "aria-label"]) if (tag.includes(a)) el.attrs[a] = attr(tag, a) ?? "";
    byId.set(el.id, el);
  }
  for (const [, id, body] of html.matchAll(/<select id="(\w+)">([\s\S]*?)<\/select>/g)) byId.get(id).value = attr(body, "value") ?? "0";
  for (const [, id, body] of html.matchAll(/<div class="seg" id="(\w+)">([\s\S]*?)<\/div>/g))
    byId.get(id).children = [...body.matchAll(/data-v="(\w+)"/g)].map(([, v]) => Object.assign(new El("BUTTON"), { dataset: { v } }));

  const document = {
    getElementById: (id) => byId.get(id) ?? null,
    createElement: (t) => new El(t.toUpperCase()),
    querySelector: () => new El("BUTTON"),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const ctx = vm.createContext({ document, window: { scrollTo() {} }, Event: class { constructor(type) { this.type = type; } } });
  vm.runInContext(html.match(/<script>\n"use strict";([\s\S]*?)<\/script>/)[1], ctx);

  return {
    run: (code) => vm.runInContext(code, ctx),
    text: (id) => byId.get(id).textContent,
    num: (id) => parseFloat(byId.get(id).textContent.replace(/[^\d.\-]*(-?[\d.,]+)[\s\S]*/, "$1").replace(/,/g, "")),
    note: (id) => byId.get("note-" + id)?.textContent ?? "",
    set(values) {
      for (const [id, v] of Object.entries(values)) {
        const el = byId.get(id);
        el.value = String(v);
        el.dispatchEvent({ type: el.tagName === "SELECT" ? "change" : "input", target: el });
      }
    },
    click: (id) => byId.get(id).click(),
    pick: (seg, v) => byId.get(seg).children.find((b) => b.dataset.v === v).click(),
  };
}

import test from "node:test";
import assert from "node:assert/strict";
import { initAllowanceNavigation, selectAllowanceSection } from "../js/allowance-navigation.js";

test("allowance tabs show one section, support keyboard navigation, and open settings links", () => {
  const names = ["received", "plan", "closeout", "settings"];
  const panels = new Map(names.map(name => [`section-${name}`, { hidden: false }]));
  const tabs = names.map(name => ({
    id: `tab-${name}`, dataset: { allowanceTab: name }, attributes: { "aria-controls": `section-${name}` }, events: {},
    setAttribute(key, value) { this.attributes[key] = value; },
    getAttribute(key) { return this.attributes[key]; },
    addEventListener(key, value) { this.events[key] = value; },
    focus() { this.focused = true; }
  }));
  const previous = { document: globalThis.document, window: globalThis.window, location: globalThis.location };
  const events = {};
  globalThis.document = { getElementById: id => panels.get(id) || tabs.find(tab => tab.id === id), querySelectorAll: () => tabs };
  globalThis.window = { addEventListener: (name, callback) => events[name] = callback };
  globalThis.location = { hash: "" };
  try {
    initAllowanceNavigation();
    selectAllowanceSection("plan");
    assert.equal(panels.get("section-plan").hidden, false);
    assert.equal([...panels.values()].filter(panel => !panel.hidden).length, 1);
    assert.equal(tabs[1].attributes["aria-selected"], "true");
    tabs[1].events.keydown({ key: "ArrowRight", preventDefault() {} });
    assert.equal(panels.get("section-closeout").hidden, false);
    assert.equal(tabs[2].focused, true);
    assert.equal(tabs[1].tabIndex, -1);
    globalThis.location.hash = "#allowance-form";
    events.hashchange();
    assert.equal(panels.get("section-settings").hidden, false);
    selectAllowanceSection("missing");
    assert.equal(panels.get("section-settings").hidden, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});

export function selectAllowanceSection(name, focus = false) {
  const selected = document.getElementById(`tab-${name}`);
  if (!selected) return;
  for (const tab of document.querySelectorAll("[data-allowance-tab]")) {
    const active = tab === selected;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
  }
  if (focus) selected.focus();
}

export function initAllowanceNavigation() {
  const tabs = [...document.querySelectorAll("[data-allowance-tab]")];
  for (const tab of tabs) {
    tab.addEventListener("click", () => selectAllowanceSection(tab.dataset.allowanceTab));
    tab.addEventListener("keydown", event => {
      const index = tabs.indexOf(tab);
      const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
        : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
          : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
      if (next === null) return;
      event.preventDefault();
      selectAllowanceSection(tabs[next].dataset.allowanceTab, true);
    });
  }
  const followHash = () => {
    if (location.hash === "#allowance-form") selectAllowanceSection("settings");
  };
  window.addEventListener("hashchange", followHash);
  followHash();
}

const KEY = "pennytracker.expense-shortcuts";
const DEFAULTS = [
  { id: "jeepney", name: "Jeepney fare", amount: 25, category: "Transportation", schoolCost: "" },
  { id: "lunch", name: "Lunch", amount: 80, category: "Food", schoolCost: "" },
  { id: "load", name: "Load", amount: 50, category: "Load", schoolCost: "" }
];

export function readShortcuts() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || "[]");
    return [...DEFAULTS, ...(Array.isArray(stored) ? stored : []).filter(item => typeof item.id === "string" && typeof item.name === "string"
      && typeof item.category === "string" && Number.isFinite(item.amount) && item.amount > 0).slice(0, 6)];
  } catch { return DEFAULTS; }
}

export function saveShortcut(expense) {
  const customs = readShortcuts().filter(item => !DEFAULTS.some(defaultItem => defaultItem.id === item.id)
    && !(item.name === expense.name && item.category === expense.category && item.schoolCost === expense.schoolCost));
  const shortcut = { id: crypto.randomUUID(), name: expense.name, amount: expense.amount, category: expense.category, schoolCost: expense.schoolCost || "" };
  localStorage.setItem(KEY, JSON.stringify([shortcut, ...customs].slice(0, 6)));
}

export function renderShortcuts(container, formatMoney, schoolPlan) {
  container.replaceChildren();
  const shortcuts = readShortcuts();
  if (schoolPlan?.enabled) {
    for (const kind of ["fare", "lunch"]) if (schoolPlan[kind] > 0) shortcuts.unshift({
      name: `School ${kind}`, amount: schoolPlan[kind], category: kind === "fare" ? "Transportation" : "Food", schoolCost: kind
    });
  }
  for (const shortcut of shortcuts) {
    const link = document.createElement("a");
    link.className = "btn btn-secondary btn-sm";
    const params = new URLSearchParams({ name: shortcut.name, amount: String(shortcut.amount), category: shortcut.category, schoolCost: shortcut.schoolCost || "" });
    link.href = `add-expense.html?${params}`;
    link.textContent = `${shortcut.name} · ${formatMoney(shortcut.amount)}`;
    container.append(link);
  }
}

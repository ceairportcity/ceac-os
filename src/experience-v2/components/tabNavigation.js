// Keep one tab stop even if the selected option disappears or is disabled.
export function tabStop(items, value) {
  const enabled = item => Array.isArray(item) || !item.disabled;
  const selected = items.findIndex(item => enabled(item) &&
    (Array.isArray(item) ? item[0] : item.value) === value);
  return selected < 0 ? items.findIndex(enabled) : selected;
}

export function navigateTabs(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const { key, currentTarget } = event;
  if (!["Home", "End", "ArrowLeft", "ArrowRight"].includes(key)) return;
  const list = currentTarget.closest('[role="tablist"]');
  const tabs = [...list.querySelectorAll(':scope > [role="tab"]:enabled')];
  const index = tabs.indexOf(currentTarget);
  if (index < 0) return;
  event.preventDefault();
  const next = key === "Home" ? 0 : key === "End" ? tabs.length - 1
    : (index + tabs.length + (key === "ArrowRight" ? 1 : -1)) % tabs.length;
  const target = tabs[next];
  if (target === currentTarget) return;
  const label = list.getAttribute("aria-label");
  target.focus();
  target.click();
  // Switching into Team oversight remounts the entire register.
  requestAnimationFrame(() => {
    if (list.isConnected || document.activeElement !== document.body || !label) return;
    const replacement = [...document.querySelectorAll('[role="tablist"]')]
      .find(node => node.getAttribute("aria-label") === label);
    replacement?.querySelector('[role="tab"][aria-selected="true"]')?.focus();
  });
}

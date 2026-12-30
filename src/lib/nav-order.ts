/** Apply a saved order (list of hrefs) to nav items; unknown/new items keep their default slot at the end. */
export function applyNavOrder<T extends { href: string }>(items: T[], order: string[] | null): T[] {
  if (!order || order.length === 0) return items;
  const byHref = new Map(items.map((i) => [i.href, i]));
  const out: T[] = [];
  for (const href of order) {
    const item = byHref.get(href);
    if (item) {
      out.push(item);
      byHref.delete(href);
    }
  }
  for (const item of items) if (byHref.has(item.href)) out.push(item);
  return out;
}

/** Move `from` to the position of `to` in a list of hrefs. */
export function moveHref(order: string[], from: string, to: string): string[] {
  if (from === to) return order;
  const next = order.filter((h) => h !== from);
  const idx = next.indexOf(to);
  if (idx === -1) return order;
  const fromIdx = order.indexOf(from);
  const toIdx = order.indexOf(to);
  // Dragging down drops after the target, dragging up drops before it.
  next.splice(fromIdx < toIdx ? idx + 1 : idx, 0, from);
  return next;
}

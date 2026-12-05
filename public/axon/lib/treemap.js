// AXON — carte thermique (treemap « squarified ») : surfaces proportionnelles aux poids, rectangles sans recouvrement dans les limites données.
export function squarify(items, x, y, w, h) {
  const out = [], list = items.filter((i) => i.weight > 0).sort((a, b) => b.weight - a.weight); const total = list.reduce((s, i) => s + i.weight, 0);
  if (!list.length || !(w > 0) || !(h > 0) || !(total > 0)) return out;
  const scale = (w * h) / total, nodes = list.map((i) => ({ item: i, area: i.weight * scale }));
  let rect = { x, y, w, h }, row = [];
  const worst = (r, side) => { const s = r.reduce((a, n) => a + n.area, 0), mx = Math.max(...r.map((n) => n.area)), mn = Math.min(...r.map((n) => n.area)); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
  const layout = (r) => {
    const s = r.reduce((a, n) => a + n.area, 0), horiz = rect.w >= rect.h, side = horiz ? rect.h : rect.w, thick = s / side; let off = 0;
    for (const n of r) { const len = n.area / thick; out.push(horiz ? { item: n.item, x: rect.x, y: rect.y + off, w: thick, h: len } : { item: n.item, x: rect.x + off, y: rect.y, w: len, h: thick }); off += len; }
    rect = horiz ? { x: rect.x + thick, y: rect.y, w: rect.w - thick, h: rect.h } : { x: rect.x, y: rect.y + thick, w: rect.w, h: rect.h - thick };
  };
  for (const n of nodes) { const side = Math.min(rect.w, rect.h); if (row.length && worst([...row, n], side) > worst(row, side)) { layout(row); row = []; } row.push(n); }
  if (row.length) layout(row);
  return out;
}

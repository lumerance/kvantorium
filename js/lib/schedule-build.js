// Расстановка уроков заезда по дням и урокам — без библиотек, детерминированно
// (при одинаковых входных данных и «варианте» получается то же расписание).
//
// Правила:
//  • каждая группа занимается блоками по 2–3 урока подряд, не больше одного
//    блока в день (не больше 3 уроков группы в день — как в образце);
//  • часы группы за заезд — из КТП (обычно 12 + 12 + 10 у сетевых групп,
//    12 + 12 + 12 у групп ДО);
//  • блоки одной группы разносятся по заезду равномерно, нагрузка по дням —
//    тоже ровная;
//  • у педагога один урок в одно время, в день не больше slotsPerDay уроков;
//  • уроки идут с первого, школьные (сетевые) группы — перед группами ДО.

export const DEFAULT_TIMES = [
  '08.00-08.40', '08.50-09.30', '09.40-10.20', '10.30-11.10', '11.20-12.00', '12.30-13.10', '13.20-14.00',
  '14.10-14.50', '15.00-15.40', '15.50-16.30', '16.40-17.20', '17.30-18.10', '18.20-19.00',
];
export const WEEKDAYS = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const weekdayIdx = (s) => (parse(s).getDay() + 6) % 7;   // пн = 0

/** По субботам доступны только первые шесть уроков. */
export function daySlots(date, slotsPerDay = DEFAULT_TIMES.length) {
  return weekdayIdx(date) === 5 ? Math.min(6, slotsPerDay) : slotsPerDay;
}

/** Учебные дни заезда: без воскресений, без суббот при пятидневке. */
export function schoolDays(from, to, fiveDay) {
  const out = [];
  if (!from || !to || from > to) return out;
  for (let d = parse(from); iso(d) <= to; d.setDate(d.getDate() + 1)) {
    const w = (d.getDay() + 6) % 7;
    if (w === 6 || (fiveDay && w === 5)) continue;
    out.push(iso(d));
    if (out.length > 60) break;
  }
  return out;
}

/** 12 -> [3,3,3,3], 10 -> [3,3,2,2], 5 -> [3,2], 2 -> [2], 1 -> [1]. */
export function splitBlocks(hours) {
  const h = Math.max(0, Math.round(hours));
  if (h <= 3) return h ? [h] : [];
  const k = Math.ceil(h / 3);
  const out = Array(k).fill(2);
  let rest = h - 2 * k;
  for (let i = 0; i < k && rest > 0; i++, rest--) out[i]++;
  return out;
}

// простой детерминированный генератор случайных чисел для «вариантов»
function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const mondayOf = (d) => { const dt = parse(d); dt.setDate(dt.getDate() - weekdayIdx(d)); return iso(dt); };

/** Учебные дни, разбитые по неделям (пн–сб). */
export function daysByWeek(days) {
  const weeks = [];
  for (const d of days) {
    const m = mondayOf(d);
    let w = weeks.find(x => x.monday === m);
    if (!w) { w = { monday: m, days: [] }; weeks.push(w); }
    w.days.push(d);
  }
  return weeks;
}

/**
 * План группы по неделям: в каждой неделе — k занятий по s уроков (s = 2 или 3,
 * в одной неделе размер один и тот же). Сумма = часам группы. Часы делятся
 * между неделями пропорционально числу учебных дней.
 * @returns {Array<{size, count}>|null}
 */
export function weekPlan(hours, weekLens, rnd = Math.random) {
  const D = weekLens.reduce((a, b) => a + b, 0);
  const opts = weekLens.map(n => {
    const o = [{ size: 0, count: 0 }];
    for (const size of [2, 3]) for (let count = 1; count <= n; count++) o.push({ size, count });
    return o;
  });
  let best = null, bestScore = Infinity;
  const pick = [];
  const rec = (i, sum) => {
    if (sum > hours) return;
    if (i === opts.length) {
      if (sum !== hours) return;
      let score = 0;
      pick.forEach((p, w) => {
        const share = hours * weekLens[w] / D;
        score += Math.abs(p.size * p.count - share);
        if (!p.count && weekLens[w] >= 2) score += 3;           // неделя без занятий — плохо
        if (p.count === weekLens[w] && weekLens[w] > 2) score += 0.8;   // каждый день подряд — тяжело
      });
      score += rnd() * 1.5;
      if (score < bestScore) { bestScore = score; best = pick.map(p => ({ ...p })); }
      return;
    }
    for (const o of opts[i]) { pick.push(o); rec(i + 1, sum + o.size * o.count); pick.pop(); }
  };
  rec(0, 0);
  return best;
}

/** Варианты занятий одной группы на неделю при текущих свободных местах. */
function weekOptions(free, hours, sizeRule) {
  const bestByCapacity = new Map();
  const sizes = hours === 1 ? [1] : [2, 3];
  const blocks = Array(free.length).fill(0);
  function visit(i, total, blockSize, adjacent) {
    if (i === free.length) {
      // Для следующих групп дни с одинаковым остатком взаимозаменяемы.
      const key = free.map((n, d) => n - blocks[d]).sort((a, b) => a - b).join(',');
      const cost = blocks.reduce((sum, size, d) => sum + size * (size - 2 * free[d]), adjacent * 8);
      const old = bestByCapacity.get(key);
      if (!old || cost < old.cost) bestByCapacity.set(key, { blocks: [...blocks], total, cost });
      return;
    }
    visit(i + 1, total, blockSize, adjacent);
    for (const size of sizes) {
      if (size > free[i] || total + size > hours || (sizeRule && blockSize && size !== blockSize)) continue;
      blocks[i] = size;
      visit(i + 1, total + size, size, adjacent + Number(i > 0 && blocks[i - 1] > 0));
      blocks[i] = 0;
    }
  }
  visit(0, 0, 0, 0);
  return [...bestByCapacity.values()];
}

/** Поиск по часам, пока номера уроков ещё не выбраны. */
function allocate(weeks, capacities, groups, uniform, budget, rnd, partial = false) {
  const free = capacities.map(row => [...row]);
  const placements = [];
  const failed = new Set();
  let steps = 0;

  function placeGroup(i) {
    if (i === groups.length) return true;
    if (++steps > budget) return false;
    const key = i + ':' + free.map(row => [...row].sort((a, b) => a - b).join(',')).join('/');
    if (failed.has(key)) return false;
    const { hours } = groups[i];
    const options = free.map(row => weekOptions(row, hours, uniform));
    const maxAfter = Array(weeks.length + 1).fill(0);
    for (let w = weeks.length - 1; w >= 0; w--) {
      maxAfter[w] = maxAfter[w + 1] + Math.max(...options[w].map(o => o.total));
    }
    if (!partial && maxAfter[0] < hours) return false;
    const target = partial ? Math.min(hours, maxAfter[0]) : hours;
    const days = weeks.reduce((sum, w) => sum + w.days.length, 0);
    for (const [w, opts] of options.entries()) {
      const expected = hours * weeks[w].days.length / days;
      for (const o of opts) o.cost += Math.abs(o.total - expected) * 18 + rnd() * 5;
      opts.sort((a, b) => a.cost - b.cost);
    }

    function choose(w, left) {
      if (++steps > budget || left > maxAfter[w]) return false;
      if (w === weeks.length) return placeGroup(i + 1);
      for (const { blocks, total } of options[w]) {
        if (total > left || left - total > maxAfter[w + 1]) continue;
        free[w] = free[w].map((n, d) => n - blocks[d]);
        placements[i][w] = blocks;
        if (choose(w + 1, left - total)) return true;
        free[w] = free[w].map((n, d) => n + blocks[d]);
        placements[i][w] = null;
      }
      return false;
    }
    placements[i] = Array(weeks.length).fill(null);
    if (!partial) {
      if (choose(0, target)) return true;
      failed.add(key);
      return false;
    }
    // Для перегруженного периода показываем лучший доступный частичный результат.
    for (let hoursToPlace = target; hoursToPlace >= 0; hoursToPlace--) {
      if (choose(0, hoursToPlace)) return true;
    }
    return false;
  }

  return placeGroup(0) ? placements : null;
}

/** Выбираем порядок блоков после распределения всех часов по дням. */
function arrangeWeek(week, wi, groups, placements, grid, rnd) {
  let bestOrder;
  let bestScore = Infinity;
  for (let t = 0; t < 24; t++) {
    const order = groups.map((group, i) => ({ group, i, tie: rnd() }));
    order.sort((a, b) => Number(a.group.isDo) - Number(b.group.isDo) || a.tie - b.tie);
    let score = 0;
    const starts = week.days.map(() => 0);
    for (const { i } of order) {
      const blocks = placements[i][wi];
      const positions = starts.filter((_, d) => blocks[d]);
      if (positions.length > 1) score += Math.max(...positions) - Math.min(...positions);
      blocks.forEach((size, d) => { starts[d] += size; });
    }
    if (score < bestScore) { bestScore = score; bestOrder = order; }
    if (!score) break;
  }
  for (const [d, date] of week.days.entries()) {
    let start = 0;
    for (const { group, i } of bestOrder) {
      const size = placements[i][wi][d];
      grid[date].fill(group.code, start, start + size);
      start += size;
    }
  }
}

/** Распределяем часы по дням, затем укладываем блоки подряд с первого урока. */
export function buildSchedule({ days, groups, slotsPerDay = DEFAULT_TIMES.length, variant = 0 }) {
  if (!days.length) return { grid: {}, placed: {}, problems: ['Нет учебных дней в выбранном периоде.'] };
  const rnd = rng(variant + 1);
  const weeks = daysByWeek(days);
  const capacities = weeks.map(w => w.days.map(d => daySlots(d, slotsPerDay)));
  const totalCapacity = capacities.flat().reduce((sum, n) => sum + n, 0);
  const active = groups.map(g => ({ ...g, hours: Math.round(Number(g.hours)), isDo: !!g.isDo, tie: rnd() }))
    .filter(g => g.hours > 0).sort((a, b) => b.hours - a.hours || a.tie - b.tie);
  const totalHours = active.reduce((sum, g) => sum + g.hours, 0);
  const grid = Object.fromEntries(days.map(d => [d, Array(slotsPerDay).fill('')]));

  let placements = null;
  if (totalHours <= totalCapacity && active.every(g => g.hours <= days.length * 3)) {
    placements = allocate(weeks, capacities, active, true, 24000, rnd) ||
      allocate(weeks, capacities, active, false, 48000, rnd);
  }
  placements ||= allocate(weeks, capacities, active, false, Infinity, rnd, true);
  weeks.forEach((week, wi) => arrangeWeek(week, wi, active, placements, grid, rnd));

  const placed = { ...Object.fromEntries(groups.map(g => [g.code, 0])), ...countPlaced(grid) };
  const problems = [];
  if (totalHours > totalCapacity) problems.push(`На ${totalHours} ч доступно только ${totalCapacity} уроков.`);
  for (const g of active) if (placed[g.code] < g.hours) {
    problems.push(`${g.code}: поставлено ${placed[g.code]} из ${g.hours} ч.`);
  }
  return { grid, placed, problems };
}

/** Один цвет на код группы во всех таблицах и счётчиках. */
export function groupHues(codes, ...grids) {
  const allCodes = new Set(codes);
  for (const grid of grids) {
    for (const row of Object.values(grid || {})) {
      for (const code of row) if (code) allCodes.add(code);
    }
  }
  // Разносим соседние группы по цветовому кругу, сохраняя уникальность оттенков.
  return new Map([...allCodes].sort().map((code, i) => [code, (i * 137.507764) % 360]));
}

/** Сколько уроков каждой группы стоит в сетке (после ручной правки). */
export function countPlaced(grid) {
  const out = {};
  for (const row of Object.values(grid)) for (const c of row) if (c) out[c] = (out[c] || 0) + 1;
  return out;
}

/** Нарушения правил в сетке: больше 3 уроков группы в день, уроки не подряд,
 *  размер блока в пределах недели, дневной лимит и пропуски с первого урока. */
export function checkGrid(grid) {
  const issues = [];
  const runsOf = (row) => {
    const per = {};
    row.forEach((c, i) => { if (c) (per[c] = per[c] || []).push(i); });
    return per;
  };
  for (const [d, row] of Object.entries(grid)) {
    for (const [c, idx] of Object.entries(runsOf(row))) {
      if (idx.length > 3) issues.push({ date: d, code: c, text: `${c}: ${idx.length} уроков в день (больше 3)` });
      if (idx[idx.length - 1] - idx[0] + 1 !== idx.length) issues.push({ date: d, code: c, text: `${c}: уроки в этот день не подряд` });
    }
    const filled = row.map((c, i) => (c ? i : -1)).filter(i => i >= 0);
    if (filled.length && filled[filled.length - 1] + 1 !== filled.length) {
      issues.push({ date: d, code: '', rule: 'gap', text: filled[0] ? 'занятия должны начинаться с первого урока' : 'окно в расписании педагога' });
    }
    if (row.slice(daySlots(d)).some(Boolean)) {
      issues.push({ date: d, code: '', rule: 'day-limit', text: `доступны только первые ${daySlots(d)} уроков` });
    }
  }
  for (const w of daysByWeek(Object.keys(grid).sort())) {
    const sizesByGroup = new Map();
    for (const d of w.days) for (const [c, idx] of Object.entries(runsOf(grid[d]))) {
      if (!sizesByGroup.has(c)) sizesByGroup.set(c, new Set());
      sizesByGroup.get(c).add(idx.length);
    }
    for (const [c, sizes] of sizesByGroup) {
      if (sizes.size > 1) {
        issues.push({ date: w.days[0], code: c, text: `${c}: в одну неделю и по ${[...sizes].sort().join(', и по ')} урока — должно быть одинаково` });
      }
    }
  }
  return issues;
}

/** Недели (пн–сб) для выгрузки: [{no, days:[{weekday, date|null}], from, to}]. */
export function weeksOf(days, fiveDay) {
  const cols = fiveDay ? 5 : 6;
  const weeks = [];
  for (const d of days) {
    const dt = parse(d);
    dt.setDate(dt.getDate() - weekdayIdx(d));
    const monday = iso(dt);
    let w = weeks.find(x => x.monday === monday);
    if (!w) {
      w = { monday, no: weeks.length + 1, days: Array.from({ length: cols }, (_, i) => ({ weekday: WEEKDAYS[i], date: null })) };
      weeks.push(w);
    }
    w.days[weekdayIdx(d)].date = d;
  }
  for (const w of weeks) {
    const ds = w.days.map(x => x.date).filter(Boolean);
    w.from = ds[0]; w.to = ds[ds.length - 1];
  }
  return weeks;
}

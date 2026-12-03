import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import Martini from '../index.js';

// The exact 5 x 5 valley deck from the task specification. Rows are y = 0..4
// from top to bottom; columns are x = 0..4 from left to right.
const ROWS = [
    [20, 10, 0, 10, 20],
    [21, 11, 1, 11, 21],
    [22, 12, 2, 12, 22],
    [23, 13, 3, 13, 23],
    [24, 14, 4, 14, 24]
];
const GRID_SIZE = 5;
const TILE_SIDE = GRID_SIZE - 1; // Martini tileSize: 4 coordinate units

const terrain = new Float32Array(ROWS.flat());
const martini = new Martini(GRID_SIZE);
const tile = martini.createTile(terrain);

const asPairs = (mesh) => Array.from(
    {length: mesh.vertices.length / 2},
    (_, i) => [mesh.vertices[2 * i], mesh.vertices[2 * i + 1]]
);
const asTriangles = (mesh) => Array.from(
    {length: mesh.triangles.length / 3},
    (_, i) => [mesh.triangles[3 * i], mesh.triangles[3 * i + 1], mesh.triangles[3 * i + 2]]
);

const errors = Array.from(tile.errors);
const zeroMesh = tile.getMesh(0);
const defaultMesh = tile.getMesh();
const fineMesh = tile.getMesh(19); // 20 > 19, so the three e=20 midpoints still split.
const coarseMesh = tile.getMesh(20); // 20 > 20 is false: stop at the four corners.

const zeroPoints = asPairs(zeroMesh);
const zeroTriangles = asTriangles(zeroMesh);
const finePoints = asPairs(fineMesh);
const fineTriangles = asTriangles(fineMesh);
const coarsePoints = asPairs(coarseMesh);
const coarseTriangles = asTriangles(coarseMesh);
const defaultPoints = asPairs(defaultMesh);
const defaultTriangles = asTriangles(defaultMesh);

const EXPECTED_ERRORS = [
    0, 0, 20, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 20, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 20, 0, 0
];
const EXPECTED_FINE_POINTS = [
    [2, 2], [4, 0], [2, 0], [0, 0], [4, 4], [0, 4], [2, 4]
];
const EXPECTED_FINE_TRIANGLES = [
    [0, 1, 2], [3, 0, 2], [4, 1, 0],
    [0, 5, 6], [4, 0, 6], [3, 5, 0]
];
const EXPECTED_COARSE_POINTS = [
    [0, 0], [4, 4], [4, 0], [0, 4]
];
const EXPECTED_COARSE_TRIANGLES = [
    [0, 1, 2], [1, 0, 3]
];

assert.equal(martini.numTriangles, 30);
assert.equal(martini.numParentTriangles, 14);
assert.equal(martini.numTriangles - martini.numParentTriangles, 16);
assert.deepEqual(errors, EXPECTED_ERRORS);
assert.deepEqual(zeroPoints, EXPECTED_FINE_POINTS);
assert.deepEqual(zeroTriangles, EXPECTED_FINE_TRIANGLES);
assert.deepEqual(defaultPoints, EXPECTED_FINE_POINTS);
assert.deepEqual(defaultTriangles, EXPECTED_FINE_TRIANGLES);
assert.deepEqual(finePoints, EXPECTED_FINE_POINTS);
assert.deepEqual(fineTriangles, EXPECTED_FINE_TRIANGLES);
assert.deepEqual(coarsePoints, EXPECTED_COARSE_POINTS);
assert.deepEqual(coarseTriangles, EXPECTED_COARSE_TRIANGLES);

const heightAt = ([x, y]) => ROWS[y][x];
const pointKey = (p) => p.join(',');
const coarseKeys = new Set(coarsePoints.map(pointKey));
const sumHeights = (points) => points.reduce((sum, p) => sum + heightAt(p), 0);
const fineHeightSum = sumHeights(finePoints);
const coarseHeightSum = sumHeights(coarsePoints);
const removedFinePoints = finePoints.filter((p) => !coarseKeys.has(pointKey(p)));
const removedHeightSum = sumHeights(removedFinePoints);

function doubledTriangleArea(a, b, c) {
    return Math.abs(
        (b[0] - a[0]) * (c[1] - a[1]) -
        (b[1] - a[1]) * (c[0] - a[0])
    );
}
function meshArea(points, triangles) {
    return triangles.reduce(
        (area, tri) => area + doubledTriangleArea(points[tri[0]], points[tri[1]], points[tri[2]]) / 2,
        0
    );
}
const fineArea = meshArea(finePoints, fineTriangles);
const coarseArea = meshArea(coarsePoints, coarseTriangles);

function onSegment(p, a, b) {
    const cross = (p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]);
    if (cross !== 0) return false;
    return Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) &&
        Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
}
function coarseRole(p) {
    const key = pointKey(p);
    if (coarseKeys.has(key)) return `粗网格顶点 C${coarsePoints.findIndex((q) => pointKey(q) === key)}`;
    for (const tri of coarseTriangles) {
        const [a, b, c] = tri.map((i) => coarsePoints[i]);
        if (onSegment(p, a, b) || onSegment(p, b, c) || onSegment(p, c, a)) {
            return '在粗三角边上，但不是粗顶点';
        }
    }
    return '在粗三角内部';
}

// Pixel mapping. Grid y grows downward, matching the row order in the prompt.
const WIDTH = 760;
const HEIGHT = 850;
const MARGIN = 100;
const SCALE = 130;
const px = (x) => MARGIN + x * SCALE;
const py = (y) => MARGIN + y * SCALE;
const xy = (p) => `${px(p[0])},${py(p[1])}`;

function heightTextColor(h) {
    // Low valley values are blue; high outer columns are orange.
    const low = [28, 126, 214];
    const middle = [241, 243, 245];
    const high = [217, 72, 15];
    const [a, b, t] = h <= 12
        ? [low, middle, h / 12]
        : [middle, high, (h - 12) / 12];
    const rgb = a.map((v, i) => Math.round(v + (b[i] - v) * t));
    return `rgb(${rgb.join(',')})`;
}

const gridLines = Array.from({length: GRID_SIZE - 1}, (_, i) => {
    const q = i + 1;
    return `
        <line x1="${px(q)}" y1="${py(0)}" x2="${px(q)}" y2="${py(TILE_SIDE)}" stroke="#e9ecef" stroke-width="1"/>
        <line x1="${px(0)}" y1="${py(q)}" x2="${px(TILE_SIDE)}" y2="${py(q)}" stroke="#e9ecef" stroke-width="1"/>`;
}).join('');

const baseDots = ROWS.map((row, y) => row.map((h, x) => `
        <circle cx="${px(x)}" cy="${py(y)}" r="3.5" fill="${heightTextColor(h)}" stroke="#ffffff" stroke-width="1"/>`).join('')
).join('');

const heightLabels = ROWS.map((row, y) => row.map((h, x) => `
        <text class="height-label" x="${px(x)}" y="${py(y) - 25}" text-anchor="middle" dominant-baseline="middle">${h}</text>`).join('')
).join('');

const fineFills = fineTriangles.map((tri, i) => `
        <polygon points="${tri.map((j) => xy(finePoints[j])).join(' ')}" fill="#1c7ed6" fill-opacity="${i % 2 === 0 ? 0.09 : 0.05}"/>`).join('');
const fineEdges = fineTriangles.map((tri) => `
        <polygon points="${tri.map((i) => xy(finePoints[i])).join(' ')}" fill="none" stroke="#1f6feb" stroke-width="2.6" stroke-linejoin="round"/>`).join('');

const coarseFills = coarseTriangles.map((tri, i) => `
        <polygon points="${tri.map((j) => xy(coarsePoints[j])).join(' ')}" fill="#f08c00" fill-opacity="${i === 0 ? 0.045 : 0.035}"/>`).join('');
const coarseEdges = coarseTriangles.map((tri) => `
        <polygon points="${tri.map((i) => xy(coarsePoints[i])).join(' ')}" fill="none" stroke="#d9480f" stroke-width="3.2" stroke-dasharray="12 7" stroke-linejoin="round" stroke-linecap="round"/>`).join('');

const coarseTagAnchors = {
    '0,0': [18, -16, 'start'],
    '4,0': [-18, -16, 'end'],
    '4,4': [-18, 27, 'end'],
    '0,4': [18, 27, 'start']
};
const coarseMarkers = coarsePoints.map((p, i) => {
    const [x, y] = p;
    const cx = px(x);
    const cy = py(y);
    const [dx, dy, anchor] = coarseTagAnchors[pointKey(p)];
    return `
        <rect x="${cx - 13}" y="${cy - 13}" width="26" height="26" rx="6" fill="none" stroke="#d9480f" stroke-width="3"/>
        <text class="coarse-tag" x="${cx + dx}" y="${cy + dy}" text-anchor="${anchor}" dominant-baseline="middle">C${i}</text>`;
}).join('');

const fineMarkers = finePoints.map((p, i) => `
        <circle cx="${px(p[0])}" cy="${py(p[1])}" r="9" fill="#1f6feb" stroke="#ffffff" stroke-width="2.5"/>
        <text class="vertex-number" x="${px(p[0])}" y="${py(p[1]) + 0.5}" text-anchor="middle" dominant-baseline="middle">${i}</text>`).join('');

const errorMarks = errors.map((e, i) => {
    if (e === 0) return '';
    const x = i % GRID_SIZE;
    const y = Math.floor(i / GRID_SIZE);
    const cx = px(x);
    const cy = py(y);
    const tagY = i === 2 ? cy - 34 : i === 12 ? cy - 29 : cy - 28;
    return `
        <circle cx="${cx}" cy="${cy}" r="19" fill="none" stroke="#e03131" stroke-width="3" stroke-dasharray="5 4"/>
        <text class="error-tag" x="${cx + 29}" y="${tagY}" text-anchor="start" dominant-baseline="middle">第 ${i + 1} 点 · e=${e}</text>`;
}).join('');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-labelledby="stage-title stage-desc">
  <title id="stage-title">五乘五谷底台面的容差 19 与容差 20 网格叠加</title>
  <desc id="stage-desc">蓝色编号点和实线是容差 0 或 19 的七个顶点、六个三角；橙色方框和虚线是容差 20 的四个角、两个三角；红色虚环标出三个误差 20 的位置。</desc>
  <style>
    .stage-title { font: 700 21px system-ui, "Noto Sans CJK SC", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif; fill: #212529; }
    .axis { font: 12px system-ui, "Noto Sans CJK SC", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif; fill: #868e96; }
    .legend { font: 14px system-ui, "Noto Sans CJK SC", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif; fill: #343a40; }
    .legend-small { font: 12px system-ui, "Noto Sans CJK SC", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif; fill: #868e96; }
    .height-label { font: 700 13px ui-monospace, Menlo, Consolas, monospace; fill: #212529; stroke: #ffffff; stroke-width: 4; paint-order: stroke; }
    .vertex-number { font: 800 11px ui-monospace, Menlo, Consolas, monospace; fill: #ffffff; }
    .coarse-tag { font: 800 12px ui-monospace, Menlo, Consolas, monospace; fill: #d9480f; stroke: #ffffff; stroke-width: 3; paint-order: stroke; }
    .error-tag { font: 800 12px system-ui, "Noto Sans CJK SC", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif; fill: #e03131; stroke: #ffffff; stroke-width: 3; paint-order: stroke; }
  </style>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="#ffffff"/>
  <text class="stage-title" x="${WIDTH / 2}" y="36" text-anchor="middle">五乘五的谷底台面：容差 19 与容差 20 同屏</text>

  <g id="layer-base">
    <rect x="${MARGIN}" y="${MARGIN}" width="${TILE_SIDE * SCALE}" height="${TILE_SIDE * SCALE}" fill="#ffffff" stroke="#adb5bd" stroke-width="1.5"/>
    ${gridLines}
    ${baseDots}
  </g>

  <g id="layer-fine-fill" class="js-fine">${fineFills}</g>
  <g id="layer-coarse-fill" class="js-coarse">${coarseFills}</g>
  <g id="layer-fine-edges" class="js-fine">${fineEdges}</g>
  <g id="layer-coarse-edges" class="js-coarse">${coarseEdges}</g>
  <g id="layer-errors" class="js-errors">${errorMarks}</g>
  <g id="layer-coarse-markers" class="js-coarse">${coarseMarkers}</g>
  <g id="layer-fine-markers" class="js-fine">${fineMarkers}</g>
  <g id="layer-labels" class="js-labels">${heightLabels}</g>

  <text class="axis" x="${px(TILE_SIDE / 2)}" y="666" text-anchor="middle">x：0 → 4，从左到右；台面边长 ${TILE_SIDE}（gridSize − 1）</text>
  <text class="axis" x="36" y="${py(TILE_SIDE / 2)}" text-anchor="middle" transform="rotate(-90 36 ${py(TILE_SIDE / 2)})">y：0 → 4，从上到下</text>

  <g id="legend">
    <line x1="92" y1="700" x2="142" y2="700" stroke="#1f6feb" stroke-width="3"/>
    <circle cx="117" cy="700" r="8" fill="#1f6feb" stroke="#ffffff" stroke-width="2"/>
    <text class="legend" x="154" y="705">容差 0 / 19：7 个蓝色编号点，6 个蓝色实线三角</text>

    <line x1="92" y1="736" x2="142" y2="736" stroke="#d9480f" stroke-width="3.2" stroke-dasharray="12 7"/>
    <rect x="105" y="724" width="24" height="24" rx="6" fill="none" stroke="#d9480f" stroke-width="3"/>
    <text class="legend" x="154" y="741">容差 20：4 个橙色方框角，2 个橙色虚线三角；20 &gt; 20 为假，停止细分</text>

    <circle cx="117" cy="772" r="10" fill="none" stroke="#e03131" stroke-width="3" stroke-dasharray="5 4"/>
    <text class="legend" x="154" y="777">误差图：第 3、13、23 个值为 20，其余 22 个值都是 0</text>

    <text class="legend-small" x="92" y="812">F0–F6 是 getMesh(19).vertices 的顺序；C0–C3 是 getMesh(20).vertices 的顺序。</text>
    <text class="legend-small" x="92" y="828">四个角两套顶点重合，所以橙色方框套在蓝色圆点外；F0=(2,2)、F2=(2,0)、F6=(2,4) 是谷底列新增的三个点。</text>
  </g>
</svg>`;

const heightGridRows = ROWS.map((row, y) => `<tr>${row.map((h, x) => {
    const index = y * GRID_SIZE + x;
    const classes = [x === 2 ? 'valley-col' : '', errors[index] > 0 ? 'error-point' : ''].filter(Boolean).join(' ');
    return `<td class="${classes}"><small>#${index + 1}</small>${h}</td>`;
}).join('')}</tr>`).join('');

const errorGridRows = Array.from({length: GRID_SIZE}, (_, y) =>
    `<tr>${errors.slice(y * GRID_SIZE, (y + 1) * GRID_SIZE).map((e, x) => {
        const index = y * GRID_SIZE + x;
        return `<td class="${e > 0 ? 'err' : ''}"><small>#${index + 1}</small><strong>${e}</strong></td>`;
    }).join('')}</tr>`
).join('');

const fineVertexRows = finePoints.map((p, i) => `
    <tr>
        <td><code>F${i}</code></td>
        <td><code>(${p[0]}, ${p[1]})</code></td>
        <td>${heightAt(p)}</td>
        <td>容差 0 / 19 的顶点顺序 #${i}</td>
        <td>${coarseRole(p)}</td>
    </tr>`).join('');

const coarseVertexRows = coarsePoints.map((p, i) => {
    const fineIndex = finePoints.findIndex((q) => pointKey(q) === pointKey(p));
    return `
    <tr>
        <td><code>C${i}</code></td>
        <td><code>(${p[0]}, ${p[1]})</code></td>
        <td>${heightAt(p)}</td>
        <td><code>F${fineIndex}</code></td>
    </tr>`;
}).join('');

function triangleRows(points, triangles) {
    return triangles.map((tri, i) => `
        <tr>
            <td>${i}</td>
            <td><code>${tri.join(', ')}</code></td>
            <td>${tri.map((j) => `<code>(${points[j][0]}, ${points[j][1]})</code>`).join(' → ')}</td>
        </tr>`).join('');
}

const columnSums = [0, 1, 2, 3, 4].map((x) => ROWS.reduce((sum, row) => sum + row[x], 0));
const rowSums = ROWS.map((row) => row.reduce((sum, h) => sum + h, 0));
const nonzeroErrorCount = errors.filter((e) => e > 0).length;
const specJson = JSON.stringify({
    terrain: terrainArray(),
    errors,
    martiniCounts: {
        numTriangles: martini.numTriangles,
        numParentTriangles: martini.numParentTriangles,
        leafTriangleCount: martini.numTriangles - martini.numParentTriangles
    },
    tolerance0: {vertices: zeroPoints, triangles: zeroTriangles},
    default: {vertices: defaultPoints, triangles: defaultTriangles},
    tolerance19: {vertices: finePoints, triangles: fineTriangles},
    tolerance20: {vertices: coarsePoints, triangles: coarseTriangles}
}, null, 2);

function terrainArray() {
    return Array.from(terrain);
}

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>五乘五谷底台面 · 容差 19 与 20 同屏</title>
<style>
  :root {
    --blue: #1f6feb;
    --orange: #d9480f;
    --red: #e03131;
    --ink: #212529;
    --muted: #6c757d;
    --line: #dee2e6;
    --bg: #f8f9fa;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font-family: system-ui, -apple-system, "Segoe UI", "Noto Sans CJK SC", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif; line-height: 1.55; }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 28px 20px 56px; }
  h1 { font-size: 26px; line-height: 1.3; margin: 0 0 8px; }
  h2 { font-size: 19px; margin: 30px 0 10px; border-left: 4px solid var(--blue); padding-left: 10px; }
  p.lead { margin: 0; color: #495057; max-width: 920px; }
  .controls { display: flex; flex-wrap: wrap; gap: 10px 14px; margin: 18px 0; }
  .controls label { background: #fff; border: 1px solid var(--line); border-radius: 999px; padding: 7px 14px; font-size: 14px; cursor: pointer; user-select: none; }
  .controls input { vertical-align: -2px; margin-right: 6px; }
  .stage { background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 10px; box-shadow: 0 1px 3px rgba(0,0,0,.06); }
  .stage svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin: 18px 0 4px; }
  .card { background: #fff; border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; }
  .card .num { font-size: 25px; font-weight: 800; line-height: 1.2; }
  .card .label { color: var(--muted); font-size: 13px; margin-top: 2px; }
  .card.blue .num { color: var(--blue); }
  .card.orange .num { color: var(--orange); }
  .card.red .num { color: var(--red); }
  table { border-collapse: collapse; width: 100%; background: #fff; margin: 8px 0 18px; font-size: 14px; }
  th, td { border: 1px solid var(--line); padding: 7px 10px; text-align: left; vertical-align: top; }
  th { background: #f1f3f5; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  code { background: #f1f3f5; padding: 1px 5px; border-radius: 4px; }
  .grid-table { width: auto; margin: 8px auto 18px; text-align: center; }
  .grid-table td { width: 68px; height: 60px; text-align: center; font-size: 18px; font-weight: 700; }
  .grid-table td small { display: block; font-size: 10px; font-weight: 500; color: #868e96; }
  .valley-col { background: #e7f1ff; }
  .error-point { box-shadow: inset 0 0 0 2px var(--red); color: var(--red); }
  .error-grid td.err { background: #ffe3e3; color: var(--red); }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
  .note { background: #fff4e6; border: 1px solid #ffd8a8; border-radius: 10px; padding: 12px 15px; margin: 12px 0; }
  details { background: #fff; border: 1px solid var(--line); border-radius: 10px; padding: 10px 14px; }
  pre { overflow: auto; max-height: 460px; background: #f8f9fa; border-radius: 8px; padding: 12px; font-size: 12px; line-height: 1.45; }
  footer { color: var(--muted); font-size: 13px; margin-top: 30px; }
  @media (max-width: 760px) { .two-col { grid-template-columns: 1fr; } .grid-table td { width: 56px; } }
</style>
</head>
<body>
<main class="wrap">
  <header>
    <h1>五乘五的谷底台面：容差 19 的七点与容差 20 的四角</h1>
    <p class="lead">同一张 Martini RTIN 台面同时叠加两档结果。容差 19 与默认（不写容差，默认 0）都保留谷底列的 <code>(2,0)</code>、<code>(2,2)</code>、<code>(2,4)</code> 三个点，得到 7 个顶点、6 个三角；容差收到 20 后，因为细分条件是 <code>errors[mid] &gt; maxError</code>，误差 20 不再触发下钻，只剩四个角和两个覆盖整面的三角。</p>
  </header>

  <section class="controls" aria-label="图层开关">
    <label><input type="checkbox" data-toggle="js-fine" checked>容差 0/19：7 点、6 三角</label>
    <label><input type="checkbox" data-toggle="js-coarse" checked>容差 20：4 角、2 三角</label>
    <label><input type="checkbox" data-toggle="js-errors" checked>误差 20 标记</label>
    <label><input type="checkbox" data-toggle="js-labels" checked>高度标签</label>
  </section>

  <section class="stage" aria-label="两档网格叠加图">
    ${svg}
  </section>

  <section class="cards" aria-label="关键计数">
    <div class="card"><div class="num">25</div><div class="label">5 × 5 个高度；台面边长 ${TILE_SIDE}</div></div>
    <div class="card"><div class="num">30 / 14 / 16</div><div class="label">可切三角 / 可再分父三角 / 最细叶三角</div></div>
    <div class="card blue"><div class="num">7 / 6</div><div class="label">容差 0、默认、容差 19：顶点 / 三角</div></div>
    <div class="card orange"><div class="num">4 / 2</div><div class="label">容差 20：角点 / 三角</div></div>
    <div class="card red"><div class="num">3 × 20</div><div class="label">误差图第 3、13、23 项；其余 ${25 - nonzeroErrorCount} 项为 0</div></div>
    <div class="card"><div class="num">94 − 88 = 6</div><div class="label">七点高度和 − 四角高度和；少掉 0+2+4</div></div>
  </section>

  <h2>25 个台面高度（行从上到下，列从左到右）</h2>
  <table class="grid-table height-grid" aria-label="台面高度网格">
    <caption style="caption-side:bottom;color:#868e96;font-size:12px;padding-top:6px">蓝底为中间谷底列 x=2；红框是误差图中非零的三个位置。</caption>
    <tbody>${heightGridRows}</tbody>
  </table>

  <h2>25 个误差值</h2>
  <table class="grid-table error-grid" aria-label="误差网格">
    <tbody>${errorGridRows}</tbody>
  </table>

  <div class="two-col">
    <section>
      <h2>容差 0 / 19 的七个顶点</h2>
      <table>
        <thead><tr><th>顺序</th><th>坐标 (x,y)</th><th>高度</th><th>容差 0/19</th><th>在容差 20 网格中的身份</th></tr></thead>
        <tbody>${fineVertexRows}</tbody>
      </table>
    </section>
    <section>
      <h2>容差 20 的四个角</h2>
      <table>
        <thead><tr><th>顺序</th><th>坐标 (x,y)</th><th>高度</th><th>对应 F 点</th></tr></thead>
        <tbody>${coarseVertexRows}</tbody>
      </table>
    </section>
  </div>

  <div class="two-col">
    <section>
      <h2>容差 0 / 19 的六个三角索引</h2>
      <table>
        <thead><tr><th>#</th><th>索引</th><th>顶点坐标</th></tr></thead>
        <tbody>${triangleRows(finePoints, fineTriangles)}</tbody>
      </table>
    </section>
    <section>
      <h2>容差 20 的两个三角索引</h2>
      <table>
        <thead><tr><th>#</th><th>索引</th><th>顶点坐标</th></tr></thead>
        <tbody>${triangleRows(coarsePoints, coarseTriangles)}</tbody>
      </table>
    </section>
  </div>

  <h2>数字账与误差为什么是 20</h2>
  <table>
    <thead><tr><th>量</th><th>数值 / 关系</th></tr></thead>
    <tbody>
      <tr><td>谷底列 x=2 的高度</td><td><code>0, 1, 2, 3, 4</code>，和为 <strong>${columnSums[2]}</strong></td></tr>
      <tr><td>最外两列 x=0、x=4</td><td>每列 <code>20,21,22,23,24</code>，和为 <strong>${columnSums[0]}</strong>；左右对称</td></tr>
      <tr><td>中间偏左、偏右列 x=1、x=3</td><td>每列 <code>10,11,12,13,14</code>，和为 <strong>${columnSums[1]}</strong>；左右对称</td></tr>
      <tr><td>各行高度和</td><td>${rowSums.join(' + ')} = <strong>${rowSums.reduce((a,b)=>a+b,0)}</strong></td></tr>
      <tr><td>容差 0/19 七点高度（F0–F6）</td><td><code>2, 20, 0, 20, 24, 24, 4</code>，和为 <strong>${fineHeightSum}</strong></td></tr>
      <tr><td>容差 20 四角高度（C0–C3）</td><td><code>20, 24, 20, 24</code>，和为 <strong>${coarseHeightSum}</strong></td></tr>
      <tr><td>减少的三个谷底点</td><td>${removedFinePoints.map((p) => `(${p[0]},${p[1]})=高度${heightAt(p)}`).join('；')}；高度和 <strong>${removedHeightSum}</strong>，正好 ${fineHeightSum} − ${coarseHeightSum}</td></tr>
      <tr><td>覆盖面积（坐标单位）</td><td>六点三角面积和 <strong>${fineArea}</strong>；两角三角面积和 <strong>${coarseArea}</strong>；都是 4 × 4 = 16</td></tr>
      <tr><td>误差 20 的来源</td><td>第 3 点 (2,0) 比较顶边端点高度平均 (20+20)/2=20 与谷底 0；第 13 点 (2,2) 比较对角线端点平均 (20+24)/2=22 与中心 2；第 23 点 (2,4) 比较底边端点平均 (24+24)/2=24 与谷底 4。三处端点插值与谷底相差 20，而不是相邻格点差 10。</td></tr>
      <tr><td>容差边界</td><td><code>19 &lt; 20</code> 时仍细分，所以容差 19 与容差 0 同 mesh；<code>20 &gt; 20</code> 不成立，所以容差 20 在四角停止。不写参数时 <code>getMesh()</code> 默认 <code>maxError = 0</code>。</td></tr>
    </tbody>
  </table>

  <div class="note">
    视觉上请同时看两层：蓝色实线六块把中间谷底列切成 <code>(2,0) → (2,2) → (2,4)</code> 的折线；橙色虚线两块只沿四个角和主对角线 <code>(0,0) → (4,4)</code> 分片，谷底列五个高度都不再拥有自己的粗网格顶点。
  </div>

  <details>
    <summary>机器可读的计算结果（由 <code>viz/build.js</code> 直接调用 <code>Martini(5)</code> 生成）</summary>
    <pre>${specJson}</pre>
  </details>

  <footer>
    命令：<code>npm test</code> 运行 Fuji 回归与本谷地方案断言；<code>npm run viz</code> 重新生成 <code>viz/valley.svg</code>、<code>viz/valley.html</code> 和根目录 <code>index.html</code>。页面无网络依赖。
  </footer>
</main>
<script>
  document.querySelectorAll('input[data-toggle]').forEach(function (input) {
    input.addEventListener('change', function () {
      document.querySelectorAll('.' + input.dataset.toggle).forEach(function (element) {
        element.style.display = input.checked ? '' : 'none';
      });
    });
  });
</script>
</body>
</html>`;

writeFileSync(new URL('./valley.svg', import.meta.url), svg);
writeFileSync(new URL('./valley.html', import.meta.url), html);
writeFileSync(new URL('../index.html', import.meta.url), html);

console.log('wrote viz/valley.svg, viz/valley.html, and index.html');
console.log('fine:', finePoints.map((p) => `(${p.join(',')})`).join(' '), fineTriangles.map((t) => t.join('-')).join(' '));
console.log('coarse:', coarsePoints.map((p) => `(${p.join(',')})`).join(' '), coarseTriangles.map((t) => t.join('-')).join(' '));
console.log(`sums fine=${fineHeightSum} coarse=${coarseHeightSum} removed=${removedHeightSum}; areas fine=${fineArea} coarse=${coarseArea}`);

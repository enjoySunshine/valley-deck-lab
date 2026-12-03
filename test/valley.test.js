import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import Martini from '../index.js';

// The five rows are ordered top to bottom; every row is ordered left to right.
const ROWS = [
    [20, 10, 0, 10, 20],
    [21, 11, 1, 11, 21],
    [22, 12, 2, 12, 22],
    [23, 13, 3, 13, 23],
    [24, 14, 4, 14, 24]
];
const TERRAIN = new Float32Array(ROWS.flat());

const FINE_POINTS = [
    [2, 2], [4, 0], [2, 0], [0, 0], [4, 4], [0, 4], [2, 4]
];
const FINE_TRIANGLES = [
    [0, 1, 2], [3, 0, 2], [4, 1, 0],
    [0, 5, 6], [4, 0, 6], [3, 5, 0]
];
const COARSE_POINTS = [
    [0, 0], [4, 4], [4, 0], [0, 4]
];
const COARSE_TRIANGLES = [
    [0, 1, 2], [1, 0, 3]
];
const EXPECTED_ERRORS = [
    0, 0, 20, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 20, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 20, 0, 0
];

const martini = new Martini(5);
const tile = martini.createTile(TERRAIN);

const pairs = (mesh) => Array.from(
    {length: mesh.vertices.length / 2},
    (_, i) => [mesh.vertices[2 * i], mesh.vertices[2 * i + 1]]
);
const triples = (mesh) => Array.from(
    {length: mesh.triangles.length / 3},
    (_, i) => [mesh.triangles[3 * i], mesh.triangles[3 * i + 1], mesh.triangles[3 * i + 2]]
);
const heightAt = ([x, y]) => ROWS[y][x];
const triangleArea = (points, tri) => {
    const [a, b, c] = tri.map((i) => points[i]);
    return Math.abs(
        (b[0] - a[0]) * (c[1] - a[1]) -
        (b[1] - a[1]) * (c[0] - a[0])
    ) / 2;
};
const meshArea = (points, triangles) =>
    triangles.reduce((total, tri) => total + triangleArea(points, tri), 0);

test('the deck has 25 heights and the RTIN tree has 30 triangles, 14 parents, 16 leaves', () => {
    assert.equal(ROWS.length, 5);
    assert.ok(ROWS.every((row) => row.length === 5));
    assert.equal(TERRAIN.length, 25);
    assert.deepEqual(Array.from(TERRAIN), ROWS.flat());

    assert.equal(martini.gridSize, 5);
    assert.equal(martini.coords.length, 30 * 4);
    assert.equal(martini.numTriangles, 30);
    assert.equal(martini.numParentTriangles, 14);
    assert.equal(martini.numTriangles - martini.numParentTriangles, 16);
});

test('the error map has e=20 only at one-based positions 3, 13 and 23', () => {
    assert.deepEqual(Array.from(tile.errors), EXPECTED_ERRORS);
    assert.deepEqual(
        EXPECTED_ERRORS.map((error, i) => [i + 1, error]).filter(([, error]) => error === 20),
        [[3, 20], [13, 20], [23, 20]]
    );
    assert.equal(EXPECTED_ERRORS.filter((error) => error === 0).length, 22);

    // The three nonzero error sites are the middle-column valley samples.
    assert.equal(TERRAIN[2], 0);
    assert.equal(TERRAIN[12], 2);
    assert.equal(TERRAIN[22], 4);
});

test('tolerance 0 and the default mesh use the same seven points and six triangles', () => {
    const zero = tile.getMesh(0);
    const defaults = tile.getMesh();

    assert.equal(zero.vertices.length, 7 * 2);
    assert.equal(zero.triangles.length, 6 * 3);
    assert.deepEqual(pairs(zero), FINE_POINTS);
    assert.deepEqual(triples(zero), FINE_TRIANGLES);

    assert.deepEqual(pairs(defaults), FINE_POINTS);
    assert.deepEqual(triples(defaults), FINE_TRIANGLES);
});

test('tolerance 19 still drills through every e=20 midpoint', () => {
    const nineteen = tile.getMesh(19);

    assert.equal(nineteen.vertices.length, 14);
    assert.equal(nineteen.triangles.length, 18);
    assert.deepEqual(pairs(nineteen), FINE_POINTS);
    assert.deepEqual(triples(nineteen), FINE_TRIANGLES);

    // The subdivision test is strict: any threshold below 20 behaves like 19.
    assert.deepEqual(pairs(tile.getMesh(19.999)), FINE_POINTS);
});

test('tolerance 20 stops at the four corners and emits two covering triangles', () => {
    const twenty = tile.getMesh(20);

    assert.equal(twenty.vertices.length, 4 * 2);
    assert.equal(twenty.triangles.length, 2 * 3);
    assert.deepEqual(pairs(twenty), COARSE_POINTS);
    assert.deepEqual(triples(twenty), COARSE_TRIANGLES);

    // A threshold strictly above the maximum error also leaves the coarse mesh.
    assert.deepEqual(pairs(tile.getMesh(20 + Number.EPSILON)), COARSE_POINTS);
});

test('the exact coordinate triangles match the six and two narrated pieces', () => {
    assert.deepEqual(
        FINE_TRIANGLES.map((tri) => tri.map((i) => FINE_POINTS[i])),
        [
            [[2, 2], [4, 0], [2, 0]],
            [[0, 0], [2, 2], [2, 0]],
            [[4, 4], [4, 0], [2, 2]],
            [[2, 2], [0, 4], [2, 4]],
            [[4, 4], [2, 2], [2, 4]],
            [[0, 0], [0, 4], [2, 2]]
        ]
    );
    assert.deepEqual(
        COARSE_TRIANGLES.map((tri) => tri.map((i) => COARSE_POINTS[i])),
        [
            [[0, 0], [4, 4], [4, 0]],
            [[4, 4], [0, 0], [0, 4]]
        ]
    );

    assert.equal(meshArea(FINE_POINTS, FINE_TRIANGLES), 16);
    assert.equal(meshArea(COARSE_POINTS, COARSE_TRIANGLES), 16);
    for (const p of [...FINE_POINTS, ...COARSE_POINTS]) {
        assert.ok(p[0] >= 0 && p[0] <= 4 && p[1] >= 0 && p[1] <= 4);
    }
});

test('the height accounts preserve the valley, outer columns and lost points', () => {
    const fineHeights = FINE_POINTS.map(heightAt);
    const coarseHeights = COARSE_POINTS.map(heightAt);

    assert.deepEqual(fineHeights, [2, 20, 0, 20, 24, 24, 4]);
    assert.equal(fineHeights.reduce((sum, h) => sum + h, 0), 94);

    assert.deepEqual(coarseHeights, [20, 24, 20, 24]);
    assert.equal(coarseHeights.reduce((sum, h) => sum + h, 0), 88);

    const coarseKeys = new Set(COARSE_POINTS.map((p) => p.join(',')));
    const removed = FINE_POINTS.filter((p) => !coarseKeys.has(p.join(',')));
    assert.deepEqual(removed, [[2, 2], [2, 0], [2, 4]]);
    assert.deepEqual(removed.map(heightAt), [2, 0, 4]);
    assert.equal(removed.map(heightAt).reduce((sum, h) => sum + h, 0), 6);
    assert.equal(FINE_POINTS.length - COARSE_POINTS.length, 3);
    assert.equal(FINE_TRIANGLES.length - COARSE_TRIANGLES.length, 4);

    const columnSums = [0, 1, 2, 3, 4].map((x) => ROWS.reduce((sum, row) => sum + row[x], 0));
    assert.deepEqual(columnSums, [110, 60, 10, 60, 110]);
    assert.equal(ROWS[0][2] - ROWS[0][1], -10);
    assert.equal(ROWS[2][2] - ROWS[2][1], -10);
    assert.equal(ROWS[4][2] - ROWS[4][1], -10);
});

test('package scripts run the original regression and the valley lab, and expose viz', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.match(pkg.scripts.test, /node test\/test\.js/);
    assert.match(pkg.scripts.test, /node --test test\/valley\.test\.js/);
    assert.equal(pkg.scripts.viz, 'node viz/build.js');
});

test('the generated stage puts tolerance 19 points and tolerance 20 corners on one page', () => {
    const buildScript = fileURLToPath(new URL('../viz/build.js', import.meta.url));
    const buildOutput = execFileSync(process.execPath, [buildScript], {encoding: 'utf8'});
    assert.match(buildOutput, /wrote viz\/valley\.svg, viz\/valley\.html, and index\.html/);

    const html = readFileSync(new URL('../viz/valley.html', import.meta.url), 'utf8');
    const svg = readFileSync(new URL('../viz/valley.svg', import.meta.url), 'utf8');
    const rootHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.equal(rootHtml, html);

    for (const text of [
        '容差 19',
        '容差 20',
        '第 3 点 · e=20',
        '第 13 点 · e=20',
        '第 23 点 · e=20',
        'id="layer-fine-markers"',
        'id="layer-coarse-markers"',
        'data-toggle="js-fine"',
        'data-toggle="js-coarse"',
        '7 个蓝色编号点',
        '4 个橙色方框角'
    ]) {
        assert.ok(html.includes(text), `HTML stage contains ${text}`);
    }
    for (const text of [
        'id="layer-fine-markers"',
        'id="layer-coarse-markers"',
        '第 3、13、23 个值为 20',
        'F0–F6',
        'C0–C3'
    ]) {
        assert.ok(svg.includes(text), `SVG stage contains ${text}`);
    }

    // MARGIN=100 and SCALE=130 in viz/build.js.
    for (const pixel of [
        'cx="360" cy="100"', // (2, 0)
        'cx="360" cy="360"', // (2, 2)
        'cx="360" cy="620"', // (2, 4)
        'x="87" y="87" width="26" height="26"', // C0 / (0, 0)
        'x="607" y="87" width="26" height="26"', // C2 / (4, 0)
        'x="607" y="607" width="26" height="26"', // C1 / (4, 4)
        'x="87" y="607" width="26" height="26"' // C3 / (0, 4)
    ]) {
        assert.ok(svg.includes(pixel), `SVG contains mapped marker ${pixel}`);
    }

    const specMatch = html.match(/<pre>([\s\S]*?)<\/pre>/);
    assert.ok(specMatch, 'HTML contains the machine-readable spec block');
    const spec = JSON.parse(specMatch[1]);
    assert.deepEqual(spec.tolerance0.vertices, FINE_POINTS);
    assert.deepEqual(spec.tolerance0.triangles, FINE_TRIANGLES);
    assert.deepEqual(spec.tolerance19.vertices, FINE_POINTS);
    assert.deepEqual(spec.tolerance19.triangles, FINE_TRIANGLES);
    assert.deepEqual(spec.tolerance20.vertices, COARSE_POINTS);
    assert.deepEqual(spec.tolerance20.triangles, COARSE_TRIANGLES);
    assert.deepEqual(spec.errors, EXPECTED_ERRORS);
});

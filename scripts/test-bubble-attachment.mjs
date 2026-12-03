import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../game/index.html', import.meta.url), 'utf8');
const engine = html.slice(html.indexOf('const MAX_COLS = 8;'), html.indexOf('// ── Game over / clear ──'));
const red = '#f00';
const yellow = '#ff0';
const blue = '#00f';

function createBoard(cells) {
  const noop = () => {};
  const context = vm.createContext({
    cells, playSnap: noop, playPop: noop, showScoreFx: noop, showToast: noop, updateHUD: noop,
    performance, setTimeout: noop, STAGE_CONFIG: [{ scoreBonus: 1 }]
  });
  const run = code => vm.runInContext(code, context);
  run(engine);
  run(`
    COLS = MAX_COLS;
    ROWS = GRID_ROWS;
    R = 20;
    CELL_W = 2 * R;
    CELL_H = Math.floor(Math.sqrt(3) * R);
    CW = (COLS * 2 + 1) * R;
    grid = Array.from({length: ROWS}, () => Array(COLS).fill(null));
    for (const [row, col, color] of cells) grid[row][col] = color;
    newShooterBubble = () => ({color: '#ff0'});
  `);
  return run;
}

test('an angel pop makes unsupported red bubbles fall and keeps ceiling-connected bubbles', () => {
  const run = createBoard([[0, 7, yellow], [1, 6, '__angel__'], [2, 7, red], [0, 0, yellow], [1, 0, red]]);
  run(`
    shooterBubble = { x: cellX(2, 6), y: cellY(2) + 6, dx: 0, dy: -1, color: '${blue}' };
    moveBubble();
  `);

  assert.equal(run('grid[1][6]'), null);
  assert.equal(run('grid[2][7]'), null);
  assert.equal(run('fallingBubbles.length'), 1);
  assert.equal(run('fallingBubbles[0].color'), red);
  assert.equal(run('grid[1][0]'), red);
  assert.equal(run('grid[0][7]'), yellow);
  assert.equal(run('shotsTowardQuiz'), 1);
});

test('ordinary matches and bombs still drop unsupported bubbles and score them', () => {
  for (const isBomb of [false, true]) {
    const cells = [[0, 0, blue], [0, 6, red], [1, 6, yellow], [2, 7, yellow]];
    if (!isBomb) cells.push([0, 7, red]);
    const run = createBoard(cells);
    run(`snapBubble({ x: cellX(0, 5), y: cellY(0), color: '${red}', isBomb: ${isBomb} }, true)`);

    assert.equal(run('fallingBubbles.length'), 2);
    assert.equal(run('grid[0][0]'), blue);
    assert.equal(run('grid[2][7]'), null);
    assert.equal(run('gameScore'), isBomb ? 84 : 80);
    assert.equal(run('shotsTowardQuiz'), 1);
  }
});

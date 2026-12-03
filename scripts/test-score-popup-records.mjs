import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const popup = readFileSync(new URL('../score-popup.js', import.meta.url), 'utf8');
const recordCode = popup.slice(popup.indexOf('  function storageKey('), popup.indexOf('  function injectCSS('));

test('game records stay separate and a tie keeps the previous record', () => {
  const records = new Map();
  const context = vm.createContext({
    location: { pathname: '/game/index.html' },
    localStorage: {
      getItem: key => records.get(key),
      setItem: (key, value) => records.set(key, value)
    }
  });
  const run = code => vm.runInContext(code, context);
  run(recordCode);

  assert.equal(run('saveBest(100, 1, 1)'), true);
  assert.equal(run("getBest('speed')"), null);
  assert.equal(run("saveBest(100, 4, 4, 'speed')"), true);
  assert.equal(run("getBest('bubble')"), null);
  assert.equal(run("saveBest(50, 1, 2, 'bubble')"), true);
  assert.equal(run("saveBest(100, 10, 10, 'speed')"), false);
  assert.equal(run("getBest('speed').total"), 4);
  assert.equal(run("saveBest(75, 3, 4, 'bubble')"), true);
  assert.equal(run("getBest('bubble').sc"), 75);
  assert.equal(run('getBest().total'), 1);
  context.location.pathname = '/game/';
  assert.equal(run("getBest('speed').sc"), 100);
});

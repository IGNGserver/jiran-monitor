'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createWatchPathMatcher } = require('../../src/shared/collectorWatch');

test('watch attribution keeps overlapping clients and excludes sibling prefixes', () => {
  const root = path.resolve('sample');
  const child = path.join(root, 'nested');
  const match = createWatchPathMatcher({
    first: [root, child],
    second: [child],
    third: [root + '-other']
  });
  assert.deepEqual(match(root), ['first']);
  assert.deepEqual(match(child), ['first', 'second']);
  assert.deepEqual(match(path.join(child, 'data.db-wal')), ['first', 'second']);
  assert.deepEqual(match(root + '-other'), ['third']);
  assert.deepEqual(match(root + '-unrelated'), []);
  assert.deepEqual(match(''), []);
  assert.deepEqual(createWatchPathMatcher({})(child), []);
});

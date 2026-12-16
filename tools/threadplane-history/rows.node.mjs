import test from 'node:test';
import assert from 'node:assert/strict';
import { audit } from './rows.ts';
const history = ['a', 'b', 'c'].map((id, i) => ({ id, role: i === 1 ? 'assistant' : 'user', text: id }));
const response = { id: 'd', role: 'assistant', text: 'delta' };
test('allow sparse, remounted and response-only windows only in measured mode', () => {
  for (const rows of [[history[0], history[2]], [response], [history[1], response]]) {
    audit(history, [...history, response], rows, true);
    assert.throws(() => audit(history, [...history, response], rows, false));
  }
  audit(history, history, history, false);
});
test('reject lost or mutated offscreen history, duplicate ids and false responses', () => {
  for (const actual of [
    history.slice(1),
    history.toReversed(),
    [{ ...history[0], text: 'lost' }, ...history.slice(1)],
    [...history, history[1]],
    [...history, { ...response, role: 'user' }],
    [...history, response, response],
  ])
    assert.throws(() => audit(history, actual, [history[2]], true));
  assert.throws(() => audit([history[0], history[0]], [history[0], history[0]], [history[0]], true));
});
test('reject empty, reordered, duplicate, foreign and mislabeled DOM rows', () => {
  for (const rows of [
    [],
    history.toReversed(),
    [history[1], history[1]],
    [response],
    [{ ...history[2], role: 'assistant' }],
  ])
    assert.throws(() => audit(history, history, rows, true));
});

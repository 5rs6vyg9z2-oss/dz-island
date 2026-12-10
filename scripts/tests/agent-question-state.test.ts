import { expect, test } from 'bun:test';
import { resolveQuestion } from '../../src/components/agentQuestionState';
import type { AgentActivity } from '../../src/components/AgentStatus';

const question = (id: number): AgentActivity => ({ state: 'needs_input', ask: { id } });

test('answer clears the same question from all three monitor states', () => {
  const states = Array.from({ length: 3 }, () => ({ current: question(1), queue: [] as AgentActivity[] }));
  for (const state of states) expect(resolveQuestion(state.current, state.queue, 1)).toEqual({ current: null, queue: [] });
});

test('duplicate completion does not dismiss the next pending question', () => {
  const next = resolveQuestion(question(1), [question(1), question(2), question(3)], 1);
  expect(next.current?.ask?.id).toBe(2);
  expect(resolveQuestion(next.current, next.queue, 1)).toEqual(next);
});

test('answering a queued question preserves the current notice and other questions', () => {
  const current = question(1);
  const next = resolveQuestion(current, [question(2), question(3)], 2);
  expect(next.current).toBe(current);
  expect(next.queue.map(item => item.ask?.id)).toEqual([3]);
});

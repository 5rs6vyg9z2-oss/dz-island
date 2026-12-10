import type { AgentActivity } from './AgentStatus';

export function resolveQuestion(current: AgentActivity | null, queue: AgentActivity[], id: number) {
  const remaining = queue.filter(item => item.ask?.id !== id);
  return current?.ask?.id === id
    ? { current: remaining.shift() ?? null, queue: remaining }
    : { current, queue: remaining };
}

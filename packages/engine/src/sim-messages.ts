/** Fluid-rate delivery. A queue has a shared backlog. For topics and streams each edge is an independent reader. */
export interface MessageState {
  pending: Map<string, number[]>;
  retained: number;
}

interface Consumer {
  id: string;
  capacity: number;
}

export interface Delivery {
  id: string;
  dispatched: number;
  delivered: number;
  failed: number;
}

export interface QueueWork {
  enqueued: number;
  rejected: number;
  dispatched: number;
  delivered: number;
  failedAfterDelivery: number;
  completed: number;
  retried: number;
  expired: number;
  enqueuedCopies: number;
}

const size = (pending: number[]) => pending.reduce((sum, count) => sum + count, 0);
export const emptyQueueWork = (): QueueWork => ({
  enqueued: 0, rejected: 0, dispatched: 0, delivered: 0, failedAfterDelivery: 0,
  completed: 0, retried: 0, expired: 0, enqueuedCopies: 0,
});

export function createMessages(role: string, edgeIds: string[], retries: number): MessageState {
  const channels = role === 'queue' || !edgeIds.length ? [''] : edgeIds;
  return { pending: new Map(channels.map((id) => [id, Array<number>(retries + 1).fill(0)])), retained: 0 };
}

export function dispatchMessages(state: MessageState, consumers: Consumer[], speed: number): [string, number][] {
  const shared = state.pending.get('');
  if (shared) {
    const total = consumers.reduce((sum, c) => sum + c.capacity, 0);
    const fraction = total > 0 ? Math.min(size(shared) / total, speed) : 0;
    return consumers.map(({ id, capacity }) => [id, capacity * fraction]);
  }
  return consumers.map(({ id, capacity }) => [id, Math.min(size(state.pending.get(id)!), capacity * speed)]);
}

/** Rejected deliveries stay pending. Accepted failures move up one retry bucket or become terminal. */
function settle(pending: number[], delivered: number, failed: number, work: QueueWork) {
  const before = size(pending);
  if (!before || !delivered) return;
  const accepted = Math.min(before, delivered);
  const failureFraction = Math.min(1, failed / delivered);
  for (let attempt = pending.length - 1; attempt >= 0; attempt--) {
    const consumed = pending[attempt]! * (accepted / before);
    pending[attempt] = Math.max(0, pending[attempt]! - consumed);
    const unsuccessful = consumed * failureFraction;
    work.completed += consumed - unsuccessful;
    if (attempt + 1 < pending.length) {
      pending[attempt + 1]! += unsuccessful;
      work.retried += unsuccessful;
    } else work.failedAfterDelivery += unsuccessful;
  }
  work.delivered += accepted;
}

export function advanceMessages(state: MessageState, deliveries: Delivery[], wanted: number, capacity: number, storage: number, stream: boolean) {
  const work = emptyQueueWork();
  for (const item of deliveries) work.dispatched += item.dispatched;
  const shared = state.pending.get('');
  if (shared) {
    const delivered = deliveries.reduce((sum, item) => sum + item.delivered, 0);
    const failed = deliveries.reduce((sum, item) => sum + item.failed, 0);
    settle(shared, delivered, failed, work);
  } else for (const item of deliveries) {
    settle(state.pending.get(item.id)!, item.delivered, item.failed, work);
  }
  const channels = [...state.pending.values()];
  const fullest = Math.max(...channels.map(size));
  work.enqueued = Math.min(wanted, capacity, stream ? storage : Math.max(0, storage - fullest));
  work.rejected = wanted - work.enqueued;
  work.enqueuedCopies = work.enqueued * channels.length;
  let remaining = 0;
  for (const pending of channels) {
    if (stream) {
      // A finite retained log evicts unread work when the reader lags beyond retention.
      let toExpire = Math.max(0, size(pending) + work.enqueued - storage);
      work.expired += toExpire;
      for (let i = pending.length - 1; i >= 0 && toExpire > 0; i--) {
        const expired = Math.min(pending[i]!, toExpire);
        pending[i]! -= expired;
        toExpire -= expired;
      }
    }
    pending[0]! += work.enqueued;
    remaining += size(pending);
  }
  if (stream) state.retained = Math.min(storage, state.retained + work.enqueued);
  return { work, remaining, retained: stream ? state.retained : undefined };
}

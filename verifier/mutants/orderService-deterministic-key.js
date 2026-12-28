// 残缺实现 B：按 payload 去重做对了，但幂等键用 user+sku+amount 拼字段。
// 日后同款复购（或并发两个同款不同意图）会被服务端误判重复。verifier 应判 FAIL。
function createOrderService(api) {
  const inflight = new Map();
  let orders = [];
  let active = 0;
  function keyOf(p) {
    return p.intentId ? 'intent:' + p.intentId
      : 'payload:' + [p.userId, p.skuId, p.qty || 1, p.amountCents].join('|');
  }
  return {
    submit(payload) {
      const key = keyOf(payload);
      if (inflight.has(key)) return inflight.get(key);
      const idempotencyKey = 'idem-' + payload.userId + '-' + payload.skuId + '-' + payload.amountCents;
      active += 1;
      const task = (async () => {
        try {
          const order = await api.createOrder(Object.assign({}, payload, { idempotencyKey: idempotencyKey }));
          orders.push(order);
          return order;
        } finally {
          active -= 1;
          inflight.delete(key);
        }
      })();
      inflight.set(key, task);
      return task;
    },
    getOrders() { return orders.slice(); },
    isSubmitting() { return active > 0; },
  };
}
module.exports = { createOrderService };

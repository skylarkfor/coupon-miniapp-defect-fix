// 残缺实现样本：同步守卫防重复，但第二个并发调用方拿不到订单结果。
const { randomId } = require('../utils/id');
function createOrderService(api) {
  const inflight = new Map();
  const orders = [];
  let active = 0;
  return {
    submit(payload) {
      const key = payload.intentId || [payload.userId, payload.skuId, payload.qty || 1, payload.amountCents].join('|');
      if (inflight.has(key)) return Promise.resolve(undefined);
      active += 1;
      const task = (async () => {
        try {
          const order = await api.createOrder(Object.assign({}, payload, { idempotencyKey: randomId('idem') }));
          orders.push(order);
          return order;
        } finally { active -= 1; inflight.delete(key); }
      })();
      inflight.set(key, task);
      return task;
    },
    getOrders() { return orders.slice(); },
    isSubmitting() { return active > 0; },
  };
}
module.exports = { createOrderService };

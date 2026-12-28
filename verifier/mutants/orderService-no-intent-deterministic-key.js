// 残缺实现 M：有 intentId 时正确，无 intentId 时幂等键拼业务字段。
// 同款顺序复购会被服务端误判重复。verifier 应判 FAIL。
// 下单服务：提交订单、防重复点击、维护本地订单列表。
//
// 防重复按「购买意图」去重，而不是全局一把锁：
// - 同一购买意图（intentId 相同，或未传 intentId 时 payload 相同）
//   并发提交只发一次请求，所有调用方拿到同一笔订单；
// - 不同购买意图并发提交互不影响，各自建单；
// - 意图完成后再次购买同款是新意图，正常建新单。
// 幂等键按购买意图生成（intentId 派生或随机），不拼业务字段，
// 否则日后同款复购会被服务端误判为重复请求。
const { randomId } = require('../utils/id');

function createOrderService(api) {
  const inflight = new Map(); // intentKey -> Promise<order>
  const completedByIntent = new Map(); // intentId -> order（迟到的重复点击）
  let orders = [];
  let activeCount = 0;

  function intentKeyOf(payload) {
    if (payload.intentId) return 'intent:' + payload.intentId;
    return (
      'payload:' +
      [payload.userId, payload.skuId, payload.qty || 1, payload.amountCents].join('|')
    );
  }

  function rememberCompleted(intentId, order) {
    completedByIntent.set(intentId, order);
    if (completedByIntent.size > 100) {
      const oldest = completedByIntent.keys().next().value;
      completedByIntent.delete(oldest);
    }
  }

  return {
    submit(payload) {
      if (!payload || !payload.skuId) {
        return Promise.reject(new Error('缺少商品信息'));
      }
      if (payload.intentId && completedByIntent.has(payload.intentId)) {
        return Promise.resolve(completedByIntent.get(payload.intentId));
      }
      const key = intentKeyOf(payload);
      if (inflight.has(key)) return inflight.get(key);

      const idempotencyKey =
        payload.idempotencyKey ||
        (payload.intentId ? 'idem-' + payload.intentId : 'idem-' + [payload.userId,payload.skuId,payload.qty||1,payload.amountCents].join('|'));
      activeCount += 1;
      const task = (async () => {
        try {
          const order = await api.createOrder(
            Object.assign({}, payload, { idempotencyKey: idempotencyKey })
          );
          orders.push(order);
          if (payload.intentId) rememberCompleted(payload.intentId, order);
          return order;
        } finally {
          activeCount -= 1;
          inflight.delete(key);
        }
      })();
      inflight.set(key, task);
      return task;
    },
    getOrders() {
      return orders.slice();
    },
    isSubmitting() {
      return activeCount > 0;
    },
  };
}

module.exports = { createOrderService };

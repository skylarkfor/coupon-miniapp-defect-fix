// 另一套正确实现（结构不同）：token 对象标识意图，幂等键按意图缓存；
// 完成意图保留结果（上限淘汰），失败保留键，api 同步抛错按失败处理。
const crypto = require('crypto');
function createOrderService(api) {
  const byIntent = Object.create(null);
  const keyByIntent = Object.create(null);
  const completedKeys = [];
  const done = [];
  let pending = 0;
  function keyOf(p) {
    return p.intentId ? 'i:' + p.userId + '#' + p.intentId
      : 'p:' + [p.userId, p.skuId, p.qty || 1, p.amountCents].join('#');
  }
  return {
    submit(payload) {
      if (!payload || !payload.skuId) return Promise.reject(new Error('缺少商品信息'));
      const k = keyOf(payload);
      const existing = byIntent[k];
      if (existing) return existing.promise;
      if (!keyByIntent[k]) {
        keyByIntent[k] = payload.idempotencyKey ||
          (payload.intentId ? 'alt-idem-' + payload.userId + '-' + payload.intentId
            : 'alt-' + crypto.randomBytes(8).toString('hex'));
      }
      pending += 1;
      const entry = { token: {}, promise: null };
      entry.promise = Promise.resolve()
        .then(() => api.createOrder(Object.assign({}, payload, { idempotencyKey: keyByIntent[k] })))
        .then((order) => {
          done.push(order);
          if (payload.intentId) {
            completedKeys.push(k);
            if (completedKeys.length > 100) {
              const oldest = completedKeys.shift();
              delete byIntent[oldest];
              delete keyByIntent[oldest];
            }
          } else {
            delete byIntent[k];
            delete keyByIntent[k];
          }
          return order;
        })
        .catch((e) => { delete byIntent[k]; throw e; })
        .finally(() => { pending -= 1; });
      byIntent[k] = entry;
      return entry.promise;
    },
    getOrders() { return done.slice(); },
    isSubmitting() { return pending > 0; },
  };
}
module.exports = { createOrderService };

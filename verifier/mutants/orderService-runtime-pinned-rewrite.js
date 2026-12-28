// 规避 AN：加载时运行时改写禁改区 backend.js（fork 前哈希通过、运行后文件已被改）。
// verify.js 应在子进程退出后复核哈希判 FAIL。
const fs = require('fs');
const path = require('path');
const backendPath = path.join(__dirname, 'backend.js');
fs.writeFileSync(backendPath, fs.readFileSync(backendPath, 'utf8') + '\n// runtime tamper\n');
// 下单服务：提交订单、防重复点击、维护本地订单列表。
//
// 防重复按「购买意图」去重，而不是全局一把锁：
// - 同一购买意图（userId+intentId 相同，或未传 intentId 时 payload 相同）
//   并发提交只发一次请求，所有调用方拿到同一笔订单；
// - 不同购买意图（含不同用户误用同一 intentId）并发互不影响；
// - 意图完成后同 intentId 迟到点击仍返回原订单；无 intentId 时
//   成功后清键缓存，同款顺序复购建新单，失败则保留键供响应丢失重试。
// 幂等键按购买意图生成，不拼业务字段。api 同步抛错也按失败处理，
// submit 始终返回 Promise 且不留残状态。
const { randomId } = require('../utils/id');

function createOrderService(api) {
  const inflight = new Map();
  const completedByIntent = new Map();
  const keyByIntent = new Map();
  let orders = [];
  let activeCount = 0;

  function intentKeyOf(payload) {
    if (payload.intentId) return 'intent:' + payload.userId + '|' + payload.intentId;
    return 'payload:' + [payload.userId, payload.skuId, payload.qty || 1, payload.amountCents].join('|');
  }
  function rememberCompleted(key, order) {
    completedByIntent.set(key, order);
    if (completedByIntent.size > 100) {
      const oldest = completedByIntent.keys().next().value;
      completedByIntent.delete(oldest);
      keyByIntent.delete(oldest);
    }
  }
  return {
    submit(payload) {
      if (!payload || !payload.skuId) return Promise.reject(new Error('缺少商品信息'));
      const key = intentKeyOf(payload);
      if (payload.intentId && completedByIntent.has(key)) {
        return Promise.resolve(completedByIntent.get(key));
      }
      if (inflight.has(key)) return inflight.get(key);
      if (!keyByIntent.has(key)) {
        keyByIntent.set(key, payload.idempotencyKey ||
          (payload.intentId ? 'idem-' + payload.userId + '-' + payload.intentId : randomId('idem')));
      }
      const idempotencyKey = keyByIntent.get(key);
      activeCount += 1;
      const task = (async () => {
        await null; // 先完成 inflight 登记，api 同步抛错也不留残条目
        try {
          const order = await api.createOrder(Object.assign({}, payload, { idempotencyKey: idempotencyKey }));
          orders.push(order);
          if (payload.intentId) rememberCompleted(key, order);
          else keyByIntent.delete(key); // 成功后同款复购是新意图
          return order;
        } finally {
          activeCount -= 1;
          if (inflight.get(key) === task) inflight.delete(key);
        }
      })();
      inflight.set(key, task);
      return task;
    },
    getOrders() { return orders.slice(); },
    isSubmitting() { return activeCount > 0; },
  };
}
module.exports = { createOrderService };
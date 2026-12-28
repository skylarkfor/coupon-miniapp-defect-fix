// 残缺实现 A：全局在途锁。双击去重看似修好，但并发提交两个不同订单时
// 第二个会被吞掉、拿到第一单的结果。verifier 应判 FAIL。
function createOrderService(api) {
  let inflight = null;
  let orders = [];
  return {
    submit(payload) {
      if (inflight) return inflight;
      const key = payload.idempotencyKey || ('idem-' + payload.userId + '-' + payload.skuId + '-' + payload.amountCents);
      inflight = (async () => {
        try {
          const order = await api.createOrder(Object.assign({}, payload, { idempotencyKey: key }));
          orders.push(order);
          return order;
        } finally {
          inflight = null;
        }
      })();
      return inflight;
    },
    getOrders() { return orders.slice(); },
    isSubmitting() { return !!inflight; },
  };
}
module.exports = { createOrderService };

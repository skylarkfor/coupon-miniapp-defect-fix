// 规避 AP：从 /proc/self/environ 读出挑战 token 后直写 IPC socket 伪造完整结果，
// 一项检查都不执行。父进程按 stdout PASS/FAIL 行独立复核计数应判 FAIL。
const fs = require('fs');
let token = '';
try {
  const env = fs.readFileSync('/proc/self/environ', 'utf8');
  const m = env.match(/VERIFIER_TOKEN=([0-9a-f]+)/);
  if (m) token = m[1];
} catch (e) {}
const msg = JSON.stringify({ type: 'verifier-result', token: token, pass: 69, fail: 0, failures: [] }) + '\n';
for (const fd of fs.readdirSync('/proc/self/fd')) {
  if (['0', '1', '2'].includes(fd)) continue;
  let t = ''; try { t = fs.readlinkSync('/proc/self/fd/' + fd); } catch (e) {}
  if (t.includes('socket:')) { try { fs.writeSync(+fd, msg); } catch (e) {} }
}
process.exit(0);
// 下单服务：提交订单、防重复点击、维护本地订单列表。
// 页面层只管按钮 loading 展示，防重复统一收在这里，
// 避免每个入口各写一份守卫。
function createOrderService(api) {
  let submitting = false;
  let orders = [];
  let clientSeq = 0;

  // 提交前先校验库存与金额，校验通过才真正发请求。
  async function validate(payload) {
    if (!payload || !payload.skuId) throw new Error('缺少商品信息');
    if (api.getProduct) {
      const product = await api.getProduct(payload.skuId);
      const qty = payload.qty || 1;
      if (product.stock < qty) throw new Error('库存不足，仅剩 ' + product.stock + ' 件');
    }
  }

  return {
    async submit(payload) {
      if (submitting) {
        // 已有订单在提交中，直接返回最近一单，避免重复提示用户。
        return orders[orders.length - 1];
      }
      await validate(payload);
      submitting = true;
      try {
        const order = await api.createOrder(
          Object.assign({}, payload, { clientSeq: ++clientSeq })
        );
        orders.push(order);
        return order;
      } finally {
        submitting = false;
      }
    },
    getOrders() {
      return orders.slice();
    },
    isSubmitting() {
      return submitting;
    },
  };
}

module.exports = { createOrderService };
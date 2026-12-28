// 模拟后端（内存服务）。
//
// 真实项目里这一层是 HTTPS 接口；为了让题目在 Node 里独立复现，
// 这里用内存数据模拟服务端行为，接口签名与真实接口保持一致：
//   fetchItems(query)        商品/优惠券列表（支持关键词与分类搜索）
//   getProduct(skuId)        商品详情
//   createOrder(payload)     下单（服务端按 idempotencyKey 幂等）
//   listOrders(userId)       我的订单
//   fetchCode(userId)        核销码（短时有效，服务端轮换）
//
// 延迟与失败注入：setLatency(ms|fn)、failNextCreateOrder(n) 等，
// 供弱网场景复现与验收使用。业务数据均为虚构。
const { randomId } = require('../utils/id');

const SEED_PRODUCTS = [
  { skuId: 'sku-tea-001', title: '青柠气泡茶 5 元券', shop: '山外山茶饮', category: '饮品', priceCents: 390, faceValueCents: 500, stock: 120, validDays: 30 },
  { skuId: 'sku-coffee-002', title: '燕麦拿铁买一送一券', shop: '巷口咖啡', category: '饮品', priceCents: 1590, faceValueCents: 3200, stock: 60, validDays: 14 },
  { skuId: 'sku-noodle-003', title: '牛肉面 8 折券', shop: '老街面馆', category: '美食', priceCents: 200, faceValueCents: 1000, stock: 200, validDays: 45 },
  { skuId: 'sku-bbq-004', title: '双人烤肉套餐券', shop: '炭火小院', category: '美食', priceCents: 12800, faceValueCents: 16800, stock: 25, validDays: 60 },
  { skuId: 'sku-movie-005', title: '周末影票立减 15 元', shop: '星河影城', category: '影音', priceCents: 990, faceValueCents: 1500, stock: 80, validDays: 21 },
  { skuId: 'sku-ktv-006', title: '欢唱 2 小时包厢券', shop: '回声 KTV', category: '影音', priceCents: 6800, faceValueCents: 9800, stock: 15, validDays: 30 },
  { skuId: 'sku-bike-007', title: '共享单车 7 天卡', shop: '风行出行', category: '出行', priceCents: 690, faceValueCents: 1200, stock: 300, validDays: 90 },
  { skuId: 'sku-taxi-008', title: '打车 10 元抵扣券', shop: '风行出行', category: '出行', priceCents: 490, faceValueCents: 1000, stock: 8, validDays: 7 },
];

const SEED_USERS = [
  { userId: 'u-demo', nickname: '演示用户', points: 1280 },
  { userId: 'u-guest', nickname: '访客', points: 0 },
];

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function createBackend(options) {
  const opts = options || {};
  let products;
  let orders;
  let orderByIdempotencyKey;
  let codeSeq;
  let latency = opts.latency == null ? 20 : opts.latency; // ms 或 (op, arg) => ms
  let codeTtlMs = opts.codeTtlMs == null ? 60 * 1000 : opts.codeTtlMs;
  const failures = { createOrder: 0, fetchItems: 0, fetchCode: 0 };
  const stats = { createOrderCalls: 0, fetchItemsCalls: 0, fetchCodeCalls: 0 };

  function reset() {
    products = clone(SEED_PRODUCTS);
    orders = [];
    orderByIdempotencyKey = new Map();
    codeSeq = 0;
    failures.createOrder = 0;
    failures.fetchItems = 0;
    failures.fetchCode = 0;
    stats.createOrderCalls = 0;
    stats.fetchItemsCalls = 0;
    stats.fetchCodeCalls = 0;
  }
  reset();

  function delay(op, arg) {
    const ms = typeof latency === 'function' ? latency(op, arg) : latency;
    if (!ms || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function maybeFail(op) {
    if (failures[op] > 0) {
      failures[op] -= 1;
      const err = new Error('网络开小差了，请稍后重试');
      err.code = 'NETWORK_ERROR';
      throw err;
    }
  }

  async function fetchItems(query) {
    stats.fetchItemsCalls += 1;
    await delay('fetchItems', query);
    maybeFail('fetchItems');
    const q = String(query || '').trim();
    const list = !q
      ? products
      : products.filter(
          (p) => p.title.indexOf(q) >= 0 || p.shop.indexOf(q) >= 0 || p.category.indexOf(q) >= 0
        );
    return clone(list);
  }

  async function getProduct(skuId) {
    await delay('getProduct', skuId);
    const found = products.find((p) => p.skuId === skuId);
    if (!found) {
      const err = new Error('商品不存在或已下架');
      err.code = 'SKU_NOT_FOUND';
      throw err;
    }
    return clone(found);
  }

  // 服务端幂等：同一 idempotencyKey 只建一单，重复请求返回已建订单，
  // 库存也只扣一次。客户端必须为「一次购买意图」提供稳定且唯一的键。
  function createOrder(payload) {
    stats.createOrderCalls += 1;
    const key = payload && payload.idempotencyKey ? String(payload.userId) + '|' + payload.idempotencyKey : null;
    if (key && orderByIdempotencyKey.has(key)) {
      return orderByIdempotencyKey.get(key);
    }
    const task = (async () => {
      await delay('createOrder', payload);
      maybeFail('createOrder');
      const product = products.find((p) => p.skuId === payload.skuId);
      if (!product) {
        const err = new Error('商品不存在或已下架');
        err.code = 'SKU_NOT_FOUND';
        throw err;
      }
      const qty = payload.qty || 1;
      if (payload.amountCents != null && payload.amountCents !== product.priceCents * qty) {
        const err = new Error('订单金额与商品价格不一致');
        err.code = 'AMOUNT_MISMATCH';
        throw err;
      }
      if (product.stock < qty) {
        const err = new Error('库存不足，仅剩 ' + product.stock + ' 件');
        err.code = 'OUT_OF_STOCK';
        throw err;
      }
      product.stock -= qty;
      const order = {
        orderId: randomId('ord'),
        userId: payload.userId,
        skuId: payload.skuId,
        title: product.title,
        qty: qty,
        amountCents: product.priceCents * qty,
        status: 'paid',
        createdAt: Date.now(),
      };
      orders.push(order);
      return clone(order);
    })();
    if (key) {
      orderByIdempotencyKey.set(key, task);
      // 下单失败时释放幂等键，允许客户端用同一购买意图重试。
      task.catch(() => {
        if (orderByIdempotencyKey.get(key) === task) orderByIdempotencyKey.delete(key);
      });
    }
    return task;
  }

  async function listOrders(userId) {
    await delay('listOrders', userId);
    return clone(orders.filter((o) => o.userId === userId).slice().reverse());
  }

  async function fetchCode(userId) {
    stats.fetchCodeCalls += 1;
    await delay('fetchCode', userId);
    maybeFail('fetchCode');
    codeSeq += 1;
    const digits = String(10000000 + ((codeSeq * 7919 + Math.floor(Math.random() * 8999)) % 89999999));
    return {
      code: digits.slice(0, 4) + ' ' + digits.slice(4),
      userId: userId,
      expiresAt: Date.now() + codeTtlMs,
    };
  }

  return {
    fetchItems,
    getProduct,
    createOrder,
    listOrders,
    fetchCode,
    reset,
    stats,
    setLatency(value) { latency = value; },
    setCodeTtl(ms) { codeTtlMs = ms; },
    failNextCreateOrder(n) { failures.createOrder += n || 1; },
    failNextFetchItems(n) { failures.fetchItems += n || 1; },
    failNextFetchCode(n) { failures.fetchCode += n || 1; },
    getStock(skuId) {
      const p = products.find((x) => x.skuId === skuId);
      return p ? p.stock : null;
    },
    listUsers() { return clone(SEED_USERS); },
  };
}

module.exports = { createBackend, SEED_PRODUCTS, SEED_USERS };

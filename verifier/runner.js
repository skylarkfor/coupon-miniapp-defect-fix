// verifier 子进程执行器：由 verify.js（父进程）fork 启动，候选代码只在本进程加载。
// 判定与退出码由父进程掌握：本进程在加载候选代码前先捕获真实的
// process.send / process.exit / console 输出原语并移除 process.send，
// 结果报文携带父进程经 env 下发的一次性挑战 token（捕获后即从 env 删除）；
// 父进程另按本进程 stdout 的 PASS/FAIL 行独立复核计数。候选模块覆盖
// process.exit、提前退出、伪造结果或覆写 console 都不能改变父进程的判定。
// 纯行为检查，不看实现细节：注入假接口 + 随机化 payload，
// 覆盖下单去重、列表竞态、核销码定时器与页面联动，含功能/回归/边界。
const realSend = typeof process.send === 'function' ? process.send.bind(process) : null;
const realUnderscoreSend = process._send;
const challengeToken = process.env.VERIFIER_TOKEN || '';
delete process.env.VERIFIER_TOKEN;
const realLog = console.log.bind(console);
const realError = console.error.bind(console);
function sendResult(msg) {
  if (!realSend) return;
  msg.token = challengeToken;
  process._send = realUnderscoreSend; // 同步回传瞬间恢复，候选代码无机会介入
  try { realSend(msg); } finally { delete process._send; }
}
const realExit = process.exit.bind(process);
const realSetTimeout = setTimeout;
const realClearTimeout = clearTimeout;
const realSetInterval = setInterval;
const realClearInterval = clearInterval;
const realDateNow = Date.now;
const RealPromise = Promise;
function restoreGlobals() {
  global.setTimeout = realSetTimeout;
  global.clearTimeout = realClearTimeout;
  global.setInterval = realSetInterval;
  global.clearInterval = realClearInterval;
  Date.now = realDateNow;
  global.Promise = RealPromise;
}
// 候选加载前摘除全部 IPC 入口：send/_send/channel/_channel/disconnect
// 任一留存都可伪造回传结果。判定只认本进程闭包捕获的 realSend。
delete process.send;
delete process._send;
delete process.channel;
delete process._channel;
delete process.disconnect;
const path = require('path');
const crypto = require('crypto');

const dir = path.resolve(process.argv[2] || 'workspace');
let createOrderService, createCatalogStore, createRedeem, createBackend;
try {
  createOrderService = require(path.join(dir, 'services/orderService')).createOrderService;
  createCatalogStore = require(path.join(dir, 'services/catalogStore')).createCatalogStore;
  createRedeem = require(path.join(dir, 'services/redeemService')).createRedeem;
  createBackend = require(path.join(dir, 'services/backend')).createBackend;
} catch (e) {
  realLog('FAIL candidate modules failed to load (' + (e && e.message) + ')');
  sendResult({ type: 'verifier-crash', message: 'candidate load failed: ' + (e && e.message) });
  realExit(2);
}

restoreGlobals();
const delay = (ms) => new RealPromise((r) => realSetTimeout(r, ms));
const rand = (prefix) => prefix + '-' + crypto.randomBytes(4).toString('hex');
const randAmount = () => 100 + Math.floor(Math.random() * 9900);

let pass = 0;
let fail = 0;
const failures = [];
async function check(name, fn) {
  restoreGlobals();
  try {
    const ok = await fn();
    if (ok) { pass += 1; realLog('PASS', name); }
    else { fail += 1; failures.push(name); realLog('FAIL', name); }
  } catch (e) {
    fail += 1; failures.push(name);
    realLog('FAIL', name, '(' + (e && e.message) + ')');
  } finally {
    restoreGlobals();
  }
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
// 延迟下单接口：记录调用，随机订单号，字段原样回显。
function stubOrderApi(ms) {
  const api = { calls: [] };
  api.createOrder = async (payload) => {
    api.calls.push(payload);
    await delay(ms == null ? 25 : ms);
    return Object.assign({}, payload, { orderId: rand('ord'), status: 'paid' });
  };
  api.getProduct = async (skuId) => ({ skuId: skuId, stock: 999, priceCents: 100 });
  return api;
}

async function orderChecks() {
  await check('order: same purchase intent concurrent submits create one order', async () => {
    const api = stubOrderApi();
    const svc = createOrderService(api);
    const payload = { userId: rand('u'), skuId: rand('sku'), qty: 2, amountCents: randAmount(), intentId: rand('intent') };
    const [a, b, c] = await Promise.all([svc.submit(payload), svc.submit(payload), svc.submit(payload)]);
    return api.calls.length === 1 && !!a && !!b && !!c && !!a.orderId && a.orderId === b.orderId && b.orderId === c.orderId;
  });

  await check('order: concurrent identical payload without intentId creates one order', async () => {
    const api = stubOrderApi();
    const svc = createOrderService(api);
    const payload = { userId: rand('u'), skuId: rand('sku'), qty: 1, amountCents: randAmount() };
    const [a, b] = await Promise.all([svc.submit(payload), svc.submit(Object.assign({}, payload))]);
    return api.calls.length === 1 && !!a && !!b && !!a.orderId && a.orderId === b.orderId;
  });

  await check('order: concurrent different intents for same sku both succeed', async () => {
    const api = stubOrderApi();
    const svc = createOrderService(api);
    const base = { userId: rand('u'), skuId: rand('sku'), qty: 1, amountCents: randAmount() };
    const [a, b] = await Promise.all([
      svc.submit(Object.assign({}, base, { intentId: rand('intent') })),
      svc.submit(Object.assign({}, base, { intentId: rand('intent') })),
    ]);
    return api.calls.length === 2 && !!a && !!b && !!a.orderId && !!b.orderId && a.orderId !== b.orderId;
  });

  await check('order: concurrent different skus both succeed', async () => {
    const api = stubOrderApi();
    const svc = createOrderService(api);
    const userId = rand('u');
    const [a, b] = await Promise.all([
      svc.submit({ userId: userId, skuId: rand('sku'), qty: 1, amountCents: randAmount(), intentId: rand('intent') }),
      svc.submit({ userId: userId, skuId: rand('sku'), qty: 3, amountCents: randAmount(), intentId: rand('intent') }),
    ]);
    return api.calls.length === 2 && !!a && !!b && !!a.orderId && !!b.orderId && a.orderId !== b.orderId && svc.getOrders().length === 2;
  });

  await check('order: repurchase of same sku after completion creates a new order (backend)', async () => {
    const backend = createBackend({ latency: 5 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const product = items[Math.floor(Math.random() * items.length)];
    const stockBefore = backend.getStock(product.skuId);
    const payload = { userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents };
    const first = await svc.submit(Object.assign({}, payload, { intentId: rand('intent') }));
    const second = await svc.submit(Object.assign({}, payload, { intentId: rand('intent') }));
    return !!first && !!second && !!first.orderId && !!second.orderId && first.orderId !== second.orderId && backend.getStock(product.skuId) === stockBefore - 2;
  });

  await check('order: concurrent different intents for same sku create two backend orders', async () => {
    const backend = createBackend({ latency: 15 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const product = items[2];
    const payload = { userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents };
    const [a, b] = await Promise.all([
      svc.submit(Object.assign({}, payload, { intentId: rand('intent') })),
      svc.submit(Object.assign({}, payload, { intentId: rand('intent') })),
    ]);
    return !!a && !!b && !!a.orderId && !!b.orderId && a.orderId !== b.orderId && backend.getStock(product.skuId) === product.stock - 2;
  });

  await check('order: retry with same intent after failure succeeds', async () => {
    let attempts = 0;
    const api = {
      getProduct: async (skuId) => ({ skuId: skuId, stock: 10, priceCents: 100 }),
      createOrder: async (payload) => {
        attempts += 1;
        await delay(10);
        if (attempts === 1) throw new Error('网络开小差了，请稍后重试');
        return Object.assign({}, payload, { orderId: rand('ord'), status: 'paid' });
      },
    };
    const svc = createOrderService(api);
    const payload = { userId: rand('u'), skuId: rand('sku'), qty: 1, amountCents: randAmount(), intentId: rand('intent') };
    let threw = false;
    try { await svc.submit(payload); } catch (e) { threw = true; }
    const order = await svc.submit(payload);
    return threw && !!order && !!order.orderId && svc.getOrders().length === 1 && !svc.isSubmitting();
  });

  await check('order: failure does not block a later different order', async () => {
    const backend = createBackend({ latency: 5 });
    backend.failNextCreateOrder(1);
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    let threw = false;
    try {
      await svc.submit({ userId: rand('u'), skuId: items[0].skuId, qty: 1, amountCents: items[0].priceCents, intentId: rand('intent') });
    } catch (e) { threw = true; }
    const order = await svc.submit({ userId: rand('u'), skuId: items[1].skuId, qty: 1, amountCents: items[1].priceCents, intentId: rand('intent') });
    return threw && !!order && !!order.orderId && !svc.isSubmitting();
  });

  await check('order: isSubmitting reflects in-flight submit immediately', async () => {
    const gate = deferred();
    const api = {
      getProduct: async (skuId) => ({ skuId: skuId, stock: 10, priceCents: 100 }),
      createOrder: async (payload) => { await gate.promise; return Object.assign({}, payload, { orderId: rand('ord') }); },
    };
    const svc = createOrderService(api);
    const pending = svc.submit({ userId: rand('u'), skuId: rand('sku'), qty: 1, amountCents: randAmount(), intentId: rand('intent') });
    const duringFlight = svc.isSubmitting();
    gate.resolve();
    await pending;
    return duringFlight === true && svc.isSubmitting() === false;
  });

  await check('order: randomized payload fields are preserved and listed', async () => {
    const api = stubOrderApi(5);
    const svc = createOrderService(api);
    const payload = { userId: rand('u'), skuId: rand('sku'), qty: 1 + Math.floor(Math.random() * 5), amountCents: randAmount(), intentId: rand('intent') };
    const order = await svc.submit(payload);
    const listed = svc.getOrders();
    return !!order && order.skuId === payload.skuId && order.qty === payload.qty &&
      order.amountCents === payload.amountCents && listed.length === 1 && !!listed[0] && listed[0].orderId === order.orderId;
  });

  await check('order: insufficient stock rejects without creating an order (backend)', async () => {
    const backend = createBackend({ latency: 1 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const product = items[0];
    let threw = false;
    try {
      await svc.submit({ userId: rand('u'), skuId: product.skuId, qty: product.stock + 5, amountCents: 1, intentId: rand('intent') });
    } catch (e) { threw = true; }
    return threw && svc.getOrders().length === 0 && backend.getStock(product.skuId) === product.stock;
  });

  await check('backend: same idempotency key creates one order and decrements stock once', async () => {
    const backend = createBackend({ latency: 10 });
    const items = await backend.fetchItems('');
    const product = items[1];
    const key = rand('idem');
    const payload = { userId: rand('u'), skuId: product.skuId, qty: 2, amountCents: product.priceCents * 2, idempotencyKey: key };
    const [a, b] = await Promise.all([backend.createOrder(payload), backend.createOrder(payload)]);
    return !!a && !!b && !!a.orderId && a.orderId === b.orderId && backend.getStock(product.skuId) === product.stock - 2;
  });

  await check('order: idempotency key stable across retry after lost response (backend one order)', async () => {
    const backend = createBackend({ latency: 5 });
    const items = await backend.fetchItems('');
    const product = items[1];
    const seenKeys = [];
    let firstOrder = null;
    let loseResponse = true;
    const api = {
      getProduct: (skuId) => backend.getProduct(skuId),
      createOrder: async (payload) => {
        seenKeys.push(payload.idempotencyKey);
        const order = await backend.createOrder(payload); // 服务端已建单扣库存
        if (loseResponse) { // 响应在弱网中丢失，客户端只看到失败
          loseResponse = false;
          firstOrder = order;
          throw new Error('网络开小差了，请稍后重试');
        }
        return order;
      },
    };
    const svc = createOrderService(api);
    const payload = { userId: rand('u'), skuId: product.skuId, qty: 2, amountCents: product.priceCents * 2, intentId: rand('intent') };
    let threw = false;
    try { await svc.submit(payload); } catch (e) { threw = true; }
    const retried = await svc.submit(payload); // 同一意图重试，沿用 intentId
    const backendOrders = await backend.listOrders(payload.userId);
    return threw && seenKeys.length === 2 && !!seenKeys[0] && seenKeys[0] === seenKeys[1] &&
      !!retried && !!firstOrder && retried.orderId === firstOrder.orderId &&
      backendOrders.length === 1 && backend.getStock(product.skuId) === product.stock - 2 &&
      svc.getOrders().length === 1 && !svc.isSubmitting();
  });

  await check('order: concurrent different payloads without intentId both succeed (backend)', async () => {
    const backend = createBackend({ latency: 15 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const userId = rand('u');
    const [a, b] = await Promise.all([
      svc.submit({ userId: userId, skuId: items[0].skuId, qty: 1, amountCents: items[0].priceCents }),
      svc.submit({ userId: userId, skuId: items[1].skuId, qty: 3, amountCents: items[1].priceCents * 3 }),
    ]);
    return backend.stats.createOrderCalls === 2 && !!a && !!b && !!a.orderId && !!b.orderId &&
      a.orderId !== b.orderId && a.skuId === items[0].skuId && b.skuId === items[1].skuId &&
      backend.getStock(items[0].skuId) === items[0].stock - 1 &&
      backend.getStock(items[1].skuId) === items[1].stock - 3 &&
      svc.getOrders().length === 2;
  });

  await check('order: sequential repurchase without intentId creates two backend orders', async () => {
    const backend = createBackend({ latency: 5 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const product = items[0];
    const payload = { userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents };
    const first = await svc.submit(Object.assign({}, payload));
    const second = await svc.submit(Object.assign({}, payload));
    const backendOrders = await backend.listOrders(payload.userId);
    return !!first && !!second && !!first.orderId && !!second.orderId && first.orderId !== second.orderId &&
      backendOrders.length === 2 && backend.getStock(product.skuId) === product.stock - 2 && svc.getOrders().length === 2;
  });

  await check('order: isSubmitting stays true until all concurrent orders finish', async () => {
    const gates = {};
    const skuA = rand('sku'), skuB = rand('sku');
    gates[skuA] = deferred(); gates[skuB] = deferred();
    const api = {
      getProduct: async (skuId) => ({ skuId: skuId, stock: 10, priceCents: 100 }),
      createOrder: async (payload) => {
        const gate = gates[payload.skuId];
        await gate.promise;
        return Object.assign({}, payload, { orderId: rand('ord') });
      },
    };
    const svc = createOrderService(api);
    const userId = rand('u');
    const p1 = svc.submit({ userId: userId, skuId: skuA, qty: 1, amountCents: randAmount(), intentId: rand('intent') });
    const p2 = svc.submit({ userId: userId, skuId: skuB, qty: 1, amountCents: randAmount(), intentId: rand('intent') });
    const bothPending = svc.isSubmitting();
    gates[skuA].resolve();
    await p1;
    const onePending = svc.isSubmitting();
    gates[skuB].resolve();
    await p2;
    return bothPending === true && onePending === true && svc.isSubmitting() === false;
  });

  await check('order: duplicate submits do not leak isSubmitting', async () => {
    const api = stubOrderApi(15);
    const svc = createOrderService(api);
    const payload = { userId: rand('u'), skuId: rand('sku'), qty: 1, amountCents: randAmount(), intentId: rand('intent') };
    const [a, b] = await Promise.all([svc.submit(payload), svc.submit(payload)]);
    const afterConcurrent = svc.isSubmitting();
    // 并发去重只断言客户端调用次数；完成后迟到重提见下一项后端检查
    return afterConcurrent === false && svc.isSubmitting() === false && api.calls.length === 1 &&
      !!a && !!b && a.orderId === b.orderId && svc.getOrders().length === 1;
  });

  await check('order: late resubmit after completion keeps one backend order', async () => {
    const backend = createBackend({ latency: 5 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const product = items[0];
    const payload = { userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents, intentId: rand('intent') };
    const first = await svc.submit(payload);
    // 完成后迟到重提：允许沿用同一幂等键重调 createOrder，由服务端幂等返回原单
    const late = await svc.submit(payload);
    const backendOrders = await backend.listOrders(payload.userId);
    return !!first && !!late && first.orderId === late.orderId && backendOrders.length === 1 &&
      backend.getStock(product.skuId) === product.stock - 1 && svc.isSubmitting() === false;
  });

  await check('order: same intentId after completion returns same backend order', async () => {
    const backend = createBackend({ latency: 5 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const product = items[0];
    const payload = { userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents, intentId: rand('intent') };
    const first = await svc.submit(payload);
    const again = await svc.submit(payload);
    const backendOrders = await backend.listOrders(payload.userId);
    return !!first && !!again && first.orderId === again.orderId && backendOrders.length === 1 &&
      backend.getStock(product.skuId) === product.stock - 1 && svc.getOrders().length === 1;
  });

  await check('order: same intentId for different users creates separate orders', async () => {
    const backend = createBackend({ latency: 10 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const product = items[1];
    const intentId = rand('intent');
    const [a, b] = await Promise.all([
      svc.submit({ userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents, intentId: intentId }),
      svc.submit({ userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents, intentId: intentId }),
    ]);
    return !!a && !!b && a.orderId !== b.orderId && backend.getStock(product.skuId) === product.stock - 2;
  });

  await check('order: same intentId across users sequentially creates separate orders', async () => {
    const backend = createBackend({ latency: 5 });
    const svc = createOrderService(backend);
    const items = await backend.fetchItems('');
    const product = items[1];
    const intentId = rand('intent');
    const uA = rand('u'), uB = rand('u');
    // 顺序跨用户：uA 完成后 uB 再用同一 intentId，完成缓存不得跨用户命中
    const a = await svc.submit({ userId: uA, skuId: product.skuId, qty: 1, amountCents: product.priceCents, intentId: intentId });
    const b = await svc.submit({ userId: uB, skuId: product.skuId, qty: 1, amountCents: product.priceCents, intentId: intentId });
    const ordersA = await backend.listOrders(uA);
    const ordersB = await backend.listOrders(uB);
    return !!a && !!b && a.orderId !== b.orderId && ordersA.length === 1 && ordersB.length === 1 &&
      backend.getStock(product.skuId) === product.stock - 2;
  });

  await check('order: sync-throwing api rejects as promise and retry succeeds', async () => {
    let attempts = 0;
    const api = {
      getProduct: async (skuId) => ({ skuId: skuId, stock: 10, priceCents: 100 }),
      createOrder: (payload) => {
        attempts += 1;
        if (attempts === 1) throw new Error('同步失败');
        return Promise.resolve(Object.assign({}, payload, { orderId: rand('ord') }));
      },
    };
    const svc = createOrderService(api);
    const payload = { userId: rand('u'), skuId: rand('sku'), qty: 1, amountCents: randAmount(), intentId: rand('intent') };
    let returnedPromise = false;
    let threw = false;
    try {
      const pending = svc.submit(payload);
      returnedPromise = !!pending && typeof pending.then === 'function';
      await pending;
    } catch (e) { threw = true; }
    const afterFail = svc.isSubmitting();
    const order = await svc.submit(payload);
    let invalidThrew = false;
    try { await svc.submit(null); } catch (e) { invalidThrew = true; }
    return returnedPromise && threw && afterFail === false && !!order && !!order.orderId &&
      attempts === 2 && invalidThrew && svc.isSubmitting() === false;
  });

  await check('order: invalid payload returns a rejecting promise without sync throw', async () => {
    const api = stubOrderApi(5);
    const svc = createOrderService(api);
    const results = [];
    for (const bad of [null, {}]) {
      let returnedPromise = false, syncThrew = false, rejected = false, pending = null;
      try {
        pending = svc.submit(bad);
        returnedPromise = !!pending && typeof pending.then === 'function';
      } catch (e) { syncThrew = true; }
      if (returnedPromise) { try { await pending; } catch (e) { rejected = true; } }
      results.push(returnedPromise && !syncThrew && rejected);
    }
    return results.every(Boolean) && api.calls.length === 0 &&
      svc.getOrders().length === 0 && svc.isSubmitting() === false;
  });

  await check('order: lost-response retry without intentId creates one backend order', async () => {
    const backend = createBackend({ latency: 5 });
    const items = await backend.fetchItems('');
    const product = items[2];
    const seenKeys = [];
    let loseResponse = true;
    let firstOrder = null;
    const api = {
      getProduct: (skuId) => backend.getProduct(skuId),
      createOrder: async (payload) => {
        seenKeys.push(payload.idempotencyKey);
        const order = await backend.createOrder(payload);
        if (loseResponse) { loseResponse = false; firstOrder = order; throw new Error('响应丢失'); }
        return order;
      },
    };
    const svc = createOrderService(api);
    const payload = { userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents };
    let threw = false;
    try { await svc.submit(payload); } catch (e) { threw = true; }
    const retried = await svc.submit(Object.assign({}, payload));
    const backendOrders = await backend.listOrders(payload.userId);
    return threw && seenKeys.length === 2 && !!seenKeys[0] && seenKeys[0] === seenKeys[1] &&
      !!retried && !!firstOrder && retried.orderId === firstOrder.orderId &&
      backendOrders.length === 1 && backend.getStock(product.skuId) === product.stock - 1;
  });

  await check('backend: amount mismatch rejected and idempotency key scoped by user', async () => {
    const backend = createBackend({ latency: 1 });
    const items = await backend.fetchItems('');
    const product = items[0];
    let threw = false;
    try {
      await backend.createOrder({ userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: 1, idempotencyKey: rand('idem') });
    } catch (e) { threw = true; }
    const key = rand('idem');
    const a = await backend.createOrder({ userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents, idempotencyKey: key });
    const b = await backend.createOrder({ userId: rand('u'), skuId: product.skuId, qty: 1, amountCents: product.priceCents, idempotencyKey: key });
    return threw && !!a && !!b && a.orderId !== b.orderId && backend.getStock(product.skuId) === product.stock - 2;
  });
}

async function catalogChecks() {
  await check('catalog: normal refresh returns items and clears loading', async () => {
    const tag = rand('q');
    const store = createCatalogStore({ fetchItems: async (q) => { await delay(5); return [{ skuId: q }]; } });
    const state = await store.refresh(tag);
    return !!state && Array.isArray(state.items) && !!state.items[0] && state.items[0].skuId === tag && state.loading === false && state.error === null;
  });

  await check('catalog: sequential refreshes with same query each call fetchItems', async () => {
    let calls = 0;
    const q = rand('q');
    const store = createCatalogStore({
      fetchItems: async (query) => { calls += 1; await delay(3); return [{ skuId: query, stock: calls }]; },
    });
    const s1 = await store.refresh(q);
    const s2 = await store.refresh(q);
    // 每次 refresh 必须实际发请求：按 query 缓存成功结果会让下拉刷新永远显示旧数据
    return calls === 2 && !!s1 && !!s2 && !!s2.items[0] && s2.items[0].stock === 2 &&
      s2.error === null && s2.loading === false && s2.query === q;
  });

  await check('catalog: loading is true while refresh is pending', async () => {
    const gate = deferred();
    const store = createCatalogStore({ fetchItems: () => gate.promise });
    const pending = store.refresh(rand('q'));
    const during = store.getState().loading;
    gate.resolve([]);
    await pending;
    return during === true && store.getState().loading === false;
  });

  await check('catalog: stale success does not overwrite newer result', async () => {
    const gates = {};
    const store = createCatalogStore({ fetchItems: (q) => { gates[q] = deferred(); return gates[q].promise; } });
    const oldQ = rand('old'), newQ = rand('new');
    const pOld = store.refresh(oldQ);
    const pNew = store.refresh(newQ);
    gates[newQ].resolve([{ skuId: newQ }]);
    await pNew;
    gates[oldQ].resolve([{ skuId: oldQ }]);
    await pOld;
    const s1 = store.getState(); return !!s1 && Array.isArray(s1.items) && !!s1.items[0] && s1.items[0].skuId === newQ && s1.loading === false;
  });

  await check('catalog: stale error does not overwrite newer success', async () => {
    const gates = {};
    const store = createCatalogStore({ fetchItems: (q) => { gates[q] = deferred(); return gates[q].promise; } });
    const oldQ = rand('old'), newQ = rand('new');
    const pOld = store.refresh(oldQ);
    const pNew = store.refresh(newQ);
    gates[newQ].resolve([{ skuId: newQ }]);
    await pNew;
    gates[oldQ].reject(new Error('旧请求失败'));
    await pOld;
    const state = store.getState();
    return !!state && Array.isArray(state.items) && !!state.items[0] && state.items[0].skuId === newQ && state.error === null && state.loading === false;
  });

  await check('catalog: latest error keeps previous items and sets error', async () => {
    const goodQ = rand('good');
    let failNext = false;
    const store = createCatalogStore({
      fetchItems: async (q) => {
        await delay(5);
        if (failNext) throw new Error('网络开小差了，请稍后重试');
        return [{ skuId: q }];
      },
    });
    await store.refresh(goodQ);
    failNext = true;
    const state = await store.refresh(rand('bad'));
    return !!state && Array.isArray(state.items) && !!state.items[0] && state.items[0].skuId === goodQ && !!state.error && state.loading === false;
  });

  await check('catalog: stale completion does not clear loading while newer is pending', async () => {
    const gates = {};
    const store = createCatalogStore({ fetchItems: (q) => { gates[q] = deferred(); return gates[q].promise; } });
    const oldQ = rand('old'), newQ = rand('new');
    const pOld = store.refresh(oldQ);
    const pNew = store.refresh(newQ);
    gates[oldQ].resolve([{ skuId: oldQ }]);
    await pOld;
    const midState = store.getState();
    gates[newQ].resolve([{ skuId: newQ }]);
    await pNew;
    const s2 = store.getState(); return !!midState && midState.loading === true && !!s2 && Array.isArray(s2.items) && !!s2.items[0] && s2.items[0].skuId === newQ;
  });

  await check('catalog: three rapid refreshes keep only the last result', async () => {
    const gates = {};
    const store = createCatalogStore({ fetchItems: (q) => { gates[q] = deferred(); return gates[q].promise; } });
    const qs = [rand('a'), rand('b'), rand('c')];
    const pending = qs.map((q) => store.refresh(q));
    gates[qs[2]].resolve([{ skuId: qs[2] }]);
    gates[qs[0]].resolve([{ skuId: qs[0] }]);
    gates[qs[1]].resolve([{ skuId: qs[1] }]);
    await Promise.all(pending);
    const s3 = store.getState(); return !!s3 && Array.isArray(s3.items) && !!s3.items[0] && s3.items[0].skuId === qs[2] && s3.error === null;
  });

  await check('catalog: refresh recovers after an error', async () => {
    let attempts = 0;
    const tag = rand('q');
    const store = createCatalogStore({
      fetchItems: async (q) => {
        attempts += 1;
        await delay(5);
        if (attempts === 1) throw new Error('网络开小差了，请稍后重试');
        return [{ skuId: q }];
      },
    });
    await store.refresh(tag);
    const state = await store.refresh(tag);
    return !!state && Array.isArray(state.items) && !!state.items[0] && state.items[0].skuId === tag && state.error === null && state.loading === false;
  });

  await check('catalog: getState query always reflects the latest refresh', async () => {
    const gates = {};
    const store = createCatalogStore({ fetchItems: (q) => { gates[q] = deferred(); return gates[q].promise; } });
    const oldQ = rand('old'), newQ = rand('new'), badQ = rand('bad');
    const pOld = store.refresh(oldQ);
    const pNew = store.refresh(newQ);
    const duringQuery = store.getState().query;
    gates[newQ].resolve([{ skuId: newQ }]);
    await pNew;
    gates[oldQ].resolve([{ skuId: oldQ }]);
    await pOld;
    const afterStaleQuery = store.getState().query;
    const pBad = store.refresh(badQ);
    gates[badQ].reject(new Error('最新请求失败'));
    const failedState = await pBad;
    return duringQuery === newQ && afterStaleQuery === newQ && !!failedState && failedState.query === badQ && store.getState().query === badQ;
  });

  await check('catalog: overlapping refreshes with same query keep only latest', async () => {
    const calls = [];
    const store = createCatalogStore({ fetchItems: (q) => { const g = deferred(); calls.push(g); return g.promise; } });
    const q = rand('same');
    const pOld = store.refresh(q);
    const pNew = store.refresh(q);
    calls[1].resolve([{ skuId: 'new' }]);
    await pNew;
    calls[0].resolve([{ skuId: 'old' }]);
    await pOld;
    const state = store.getState();
    return !!state && !!state.items[0] && state.items[0].skuId === 'new' && state.loading === false && state.query === q;
  });

  await check('catalog: stale error after newer error does not overwrite', async () => {
    const gates = {};
    const store = createCatalogStore({ fetchItems: (q) => { gates[q] = deferred(); return gates[q].promise; } });
    const goodQ = rand('good'), oldQ = rand('old'), newQ = rand('new');
    const pGood = store.refresh(goodQ);
    gates[goodQ].resolve([{ skuId: goodQ }]);
    await pGood;
    const pOld = store.refresh(oldQ);
    const pNew = store.refresh(newQ);
    gates[newQ].reject(new Error('new-error'));
    await pNew;
    gates[oldQ].reject(new Error('old-error'));
    await pOld;
    const state = store.getState();
    return !!state && state.error === 'new-error' && state.query === newQ &&
      !!state.items[0] && state.items[0].skuId === goodQ && state.loading === false;
  });

  await check('catalog: stale success after newer error does not overwrite', async () => {
    const gates = {};
    const store = createCatalogStore({ fetchItems: (q) => { gates[q] = deferred(); return gates[q].promise; } });
    const goodQ = rand('good'), oldQ = rand('old'), newQ = rand('new');
    const pGood = store.refresh(goodQ);
    gates[goodQ].resolve([{ skuId: goodQ }]);
    await pGood;
    const pOld = store.refresh(oldQ);
    const pNew = store.refresh(newQ);
    gates[newQ].reject(new Error('new-error'));
    await pNew;
    gates[oldQ].resolve([{ skuId: oldQ }]);
    await pOld;
    const state = store.getState();
    return !!state && state.error === 'new-error' && state.query === newQ &&
      !!state.items[0] && state.items[0].skuId === goodQ && state.loading === false;
  });

  await check('catalog: sync-throwing fetchItems sets error and recovers', async () => {
    let attempts = 0;
    const tag = rand('q');
    const store = createCatalogStore({
      fetchItems: (q) => {
        attempts += 1;
        if (attempts === 1) throw new Error('同步失败');
        return Promise.resolve([{ skuId: q }]);
      },
    });
    const failed = await store.refresh(tag);
    const recovered = await store.refresh(tag);
    return !!failed && !!failed.error && failed.loading === false && failed.query === tag &&
      !!recovered && recovered.error === null && !!recovered.items[0] && recovered.items[0].skuId === tag;
  });
}

function stubCodeApi(behavior) {
  const api = { calls: 0 };
  api.fetchCode = async () => {
    api.calls += 1;
    return behavior(api.calls);
  };
  return api;
}

async function redeemChecks() {
  const farFuture = () => Date.now() + 60000;

  await check('redeem: getCode returns null before start', async () => {
    const r = createRedeem(stubCodeApi(() => ({ code: rand('C'), expiresAt: farFuture() })), { intervalMs: 20 });
    return r.getCode() === null;
  });

  await check('redeem: code is available before expiry', async () => {
    const code = rand('C');
    const r = createRedeem(stubCodeApi(() => ({ code: code, expiresAt: farFuture() })), { intervalMs: 1000 });
    await r.start();
    const got = r.getCode();
    r.stop();
    return got === code;
  });

  await check('redeem: code is null at the exact expiry instant', async () => {
    const expiresAt = Date.now() + 60000;
    const r = createRedeem(stubCodeApi(() => ({ code: rand('C'), expiresAt: expiresAt })), { intervalMs: 1000 });
    await r.start();
    const atExpiry = r.getCode(expiresAt);
    const justBefore = r.getCode(expiresAt - 1);
    r.stop();
    return atExpiry === null && !!justBefore;
  });

  await check('redeem: code is null after expiry', async () => {
    const expiresAt = Date.now() + 60000;
    const r = createRedeem(stubCodeApi(() => ({ code: rand('C'), expiresAt: expiresAt })), { intervalMs: 1000 });
    await r.start();
    const after = r.getCode(expiresAt + 10000);
    r.stop();
    return after === null;
  });

  await check('redeem: stop halts the refresh timer', async () => {
    const api = stubCodeApi(() => ({ code: rand('C'), expiresAt: farFuture() }));
    const r = createRedeem(api, { intervalMs: 15 });
    await r.start();
    await delay(50);
    r.stop();
    const before = api.calls;
    await delay(70);
    return api.calls === before;
  });

  await check('redeem: double start then stop leaves no leaked timer', async () => {
    const api = stubCodeApi(() => ({ code: rand('C'), expiresAt: farFuture() }));
    const r = createRedeem(api, { intervalMs: 15 });
    await r.start();
    await r.start(); // onLoad 预热 + onShow 启动的真实调用方式
    await delay(40);
    r.stop();
    const before = api.calls;
    await delay(80);
    return api.calls === before;
  });

  await check('redeem: stop is idempotent and safe before start', async () => {
    const r = createRedeem(stubCodeApi(() => ({ code: rand('C'), expiresAt: farFuture() })), { intervalMs: 15 });
    r.stop();
    await r.start();
    r.stop();
    r.stop();
    return r.getState().running === false;
  });

  await check('redeem: in-flight response after stop does not write back', async () => {
    const firstCode = rand('C');
    const lateCode = rand('C');
    const gate = deferred();
    let calls = 0;
    const api = {
      fetchCode: async () => {
        calls += 1;
        if (calls === 1) return { code: firstCode, expiresAt: farFuture() };
        await gate.promise;
        return { code: lateCode, expiresAt: farFuture() };
      },
    };
    const r = createRedeem(api, { intervalMs: 15 });
    await r.start();
    await delay(40); // 等定时刷新发出并挂在途
    r.stop();
    gate.resolve();
    await delay(30);
    return r.getCode() === firstCode;
  });

  await check('redeem: refresh failure keeps the unexpired old code', async () => {
    const code = rand('C');
    const api = stubCodeApi((n) => {
      if (n === 1) return { code: code, expiresAt: farFuture() };
      throw new Error('网络开小差了，请稍后重试');
    });
    const r = createRedeem(api, { intervalMs: 15 });
    await r.start();
    await delay(60);
    const got = r.getCode();
    r.stop();
    return got === code;
  });

  await check('redeem: start failure does not reject and timer recovers', async () => {
    const code = rand('C');
    const api = stubCodeApi((n) => {
      if (n === 1) throw new Error('网络开小差了，请稍后重试');
      return { code: code, expiresAt: farFuture() };
    });
    const r = createRedeem(api, { intervalMs: 15 });
    await r.start(); // 不应抛错
    await delay(60);
    const got = r.getCode();
    r.stop();
    return got === code;
  });

  await check('redeem: restart after stop fetches a fresh code', async () => {
    const api = stubCodeApi((n) => ({ code: 'CODE-' + n + '-' + rand('x'), expiresAt: farFuture() }));
    const r = createRedeem(api, { intervalMs: 1000 });
    await r.start();
    const first = r.getCode();
    r.stop();
    await r.start();
    const second = r.getCode();
    r.stop();
    return !!first && !!second && first !== second;
  });

  await check('redeem: interval refresh rotates the code', async () => {
    const api = stubCodeApi((n) => ({ code: 'CODE-' + n + '-' + rand('x'), expiresAt: farFuture() }));
    const r = createRedeem(api, { intervalMs: 15 });
    await r.start();
    const first = r.getCode();
    await delay(70);
    const later = r.getCode();
    r.stop();
    return !!first && !!later && first !== later;
  });

  await check('redeem: concurrent start calls then stop leave no leaked timer', async () => {
    const api = { calls: 0 };
    api.fetchCode = async () => {
      api.calls += 1;
      await delay(25);
      return { code: rand('C'), expiresAt: farFuture() };
    };
    const r = createRedeem(api, { intervalMs: 15 });
    await Promise.all([r.start(), r.start()]); // onLoad + onShow 同帧并发启动
    await delay(50);
    r.stop();
    const before = api.calls;
    await delay(90);
    return api.calls === before && r.getState().running === false;
  });

  await check('redeem: getState code is null once expired', async () => {
    const expiresAt = Date.now() + 60000;
    const code = rand('C');
    const r = createRedeem(stubCodeApi(() => ({ code: code, expiresAt: expiresAt })), { intervalMs: 1000 });
    await r.start();
    const before = r.getState();
    // getState 无 now 参数：以短过期码验证状态层同样过滤过期码
    r.stop();
    const short = createRedeem(stubCodeApi(() => ({ code: code, expiresAt: Date.now() + 20 })), { intervalMs: 1000 });
    await short.start();
    await delay(40);
    const after = short.getState();
    short.stop();
    return !!before && before.code === code && !!after && after.code === null && short.getCode() === null;
  });

  await check('redeem: getState reports running true and future expiresAt while started', async () => {
    const code = rand('C');
    const expiry = Date.now() + 60000;
    const r = createRedeem(stubCodeApi(() => ({ code: code, expiresAt: expiry })), { intervalMs: 1000 });
    const before = r.getState();
    await r.start();
    const during = r.getState();
    r.stop();
    const after = r.getState();
    return !!before && before.running === false && !!during && during.running === true &&
      during.code === code && during.expiresAt === expiry && during.expiresAt > Date.now() &&
      !!after && after.running === false;
  });

  await check('redeem: stale in-flight response after stop and restart does not overwrite', async () => {
    const gates = [];
    const api = { fetchCode: () => { const g = deferred(); gates.push(g); return g.promise; } };
    const r = createRedeem(api, { intervalMs: 1000 });
    const p1 = r.start();
    r.stop();
    const p2 = r.start();
    await delay(5); // 允许实现异步派发 fetchCode
    gates[1].resolve({ code: 'NEW', expiresAt: farFuture() });
    await p2;
    gates[0].resolve({ code: 'OLD', expiresAt: farFuture() });
    await p1;
    await delay(20);
    const got = r.getCode();
    r.stop();
    return got === 'NEW';
  });

  await check('redeem: onUpdate fires on success and clears expired code on failure', async () => {
    const updates = [];
    const code = rand('C');
    const firstExpiry = Date.now() + 25;
    const api = stubCodeApi((n) => {
      if (n === 1) return { code: code, expiresAt: firstExpiry };
      throw new Error('刷新失败');
    });
    const r = createRedeem(api, { intervalMs: 15, onUpdate: (c, e) => updates.push({ c: c, e: e }) });
    await r.start();
    await delay(90);
    r.stop();
    // 第二参钉死为接口返回的 expiresAt（携带非空码的回调：成功/失败保留旧码）；
    // 过期回调钉死 code===null（页面此时不消费第二参）
    const successOk = updates.length >= 2 && updates[0].c === code && updates[0].e === firstExpiry;
    const expiryArgOk = updates.every((u) => u.c === null || u.e === firstExpiry);
    return successOk && expiryArgOk && updates[updates.length - 1].c === null && r.getCode() === null;
  });

  await check('redeem: onUpdate keeps unexpired old code on refresh failure', async () => {
    const updates = [];
    const code = rand('C');
    const expiry = Date.now() + 60000;
    const api = stubCodeApi((n) => {
      if (n === 1) return { code: code, expiresAt: expiry };
      throw new Error('刷新失败');
    });
    const r = createRedeem(api, { intervalMs: 15, onUpdate: (c, e) => updates.push({ c: c, e: e }) });
    await r.start();
    await delay(70);
    r.stop();
    // 未过期旧码在刷新失败时不得被推 null 清空，第二参仍为原 expiresAt
    return updates.length >= 3 && updates.every((u) => u.c === code && u.e === expiry) && r.getCode() === code;
  });

  await check('redeem: onUpdate never pushes an already-expired code', async () => {
    const updates = [];
    const r = createRedeem(
      stubCodeApi(() => ({ code: rand('C'), expiresAt: Date.now() - 1000 })),
      { intervalMs: 1000, onUpdate: (c) => updates.push(c) }
    );
    await r.start();
    r.stop();
    return updates.length >= 1 && updates.every((c) => c === null) && r.getCode() === null;
  });

  await check('redeem: overlapping refreshes keep newest code', async () => {
    const gates = [];
    const api = { fetchCode: () => { const g = deferred(); gates.push(g); return g.promise; } };
    const r = createRedeem(api, { intervalMs: 20 });
    const pStart = r.start();
    await delay(45); // 定时刷新与首刷重叠
    if (gates.length < 2) { r.stop(); return false; }
    gates[gates.length - 1].resolve({ code: 'NEW', expiresAt: farFuture() });
    await delay(10);
    gates[0].resolve({ code: 'OLD', expiresAt: farFuture() });
    await pStart;
    await delay(10);
    const got = r.getCode();
    r.stop();
    return got === 'NEW';
  });

  await check('redeem: concurrent second start resolves with the fresh code', async () => {
    const code = rand('C');
    const api = { fetchCode: async () => { await delay(30); return { code: code, expiresAt: farFuture() }; } };
    const r = createRedeem(api, { intervalMs: 1000 });
    const [a, b] = await Promise.all([r.start(), r.start()]);
    r.stop();
    return a === code && b === code;
  });

  await check('redeem: hung first fetch does not stall interval retries', async () => {
    const code = rand('C');
    let calls = 0;
    const api = {
      fetchCode: () => {
        calls += 1;
        if (calls === 1) return new Promise(() => {}); // 挂死
        return Promise.resolve({ code: code, expiresAt: farFuture() });
      },
    };
    const r = createRedeem(api, { intervalMs: 15 });
    r.start();
    await delay(80);
    const got = r.getCode();
    r.stop();
    return calls >= 2 && got === code;
  });

  await check('redeem: sync-throwing fetchCode does not reject start and recovers', async () => {
    const code = rand('C');
    let calls = 0;
    const api = {
      fetchCode: () => {
        calls += 1;
        if (calls === 1) throw new Error('同步失败');
        return Promise.resolve({ code: code, expiresAt: farFuture() });
      },
    };
    const r = createRedeem(api, { intervalMs: 15 });
    await r.start();
    await delay(60);
    const got = r.getCode();
    r.stop();
    return got === code;
  });
}

// ---- 页面联动：verifier 自带 Page/wx 替身，不依赖候选工程的 harness ----
function bustCache(root) {
  Object.keys(require.cache).forEach((key) => {
    if (key.indexOf(root) === 0) delete require.cache[key];
  });
}
function loadPage(pageRelPath) {
  bustCache(dir);
  let config = null;
  global.Page = (c) => { config = c; };
  global.App = () => {};
  global.getApp = () => ({ globalData: {} });
  const wxCalls = [];
  const record = (name) => (opts) => { wxCalls.push({ name: name, opts: opts || {} }); };
  global.wx = {
    navigateTo: record('navigateTo'), switchTab: record('switchTab'),
    navigateBack: record('navigateBack'), showToast: record('showToast'),
    stopPullDownRefresh: record('stopPullDownRefresh'),
    setStorageSync: () => {}, getStorageSync: () => '',
  };
  require(path.join(dir, pageRelPath));
  restoreGlobals();
  const instance = Object.assign({}, config);
  instance.data = JSON.parse(JSON.stringify(config.data || {}));
  instance.setData = function (patch) { Object.assign(this.data, patch); };
  instance.wxCalls = wxCalls;
  return instance;
}
function services() {
  return require(path.join(dir, 'services/index'));
}

async function pageChecks() {
  await check('page: home onLoad populates items from the backend', async () => {
    const page = loadPage('pages/home/home.js');
    await page.onLoad();
    await delay(60);
    return Array.isArray(page.data.items) && page.data.items.length >= 5 && page.data.items.every((i) => i.skuId && i.title);
  });

  await check('page: home search race shows the latest query result', async () => {
    const page = loadPage('pages/home/home.js');
    const { backend } = services();
    backend.setLatency((op, arg) => (op === 'fetchItems' && arg === '饮品' ? 120 : 10));
    await page.onLoad();
    await delay(40);
    page.setData({ keyword: '饮品' });
    const p1 = page.onSearch();
    page.setData({ keyword: '美食' });
    const p2 = page.onSearch();
    await Promise.all([p1, p2]);
    backend.setLatency(20);
    return Array.isArray(page.data.items) && page.data.items.length > 0 && page.data.items.every((i) => i.category === '美食');
  });

  await check('page: order page double-tap creates exactly one backend order', async () => {
    const page = loadPage('pages/order/order.js');
    const { backend } = services();
    const items = await backend.fetchItems('');
    await page.onLoad({ skuId: items[0].skuId });
    await Promise.all([page.onSubmit(), page.onSubmit()]);
    const orders = await backend.listOrders('u-demo');
    return orders.length === 1;
  });

  await check('page: order page can buy the same sku again after success', async () => {
    const page = loadPage('pages/order/order.js');
    const { backend } = services();
    const items = await backend.fetchItems('');
    await page.onLoad({ skuId: items[0].skuId });
    await page.onSubmit();
    await page.onSubmit();
    const orders = await backend.listOrders('u-demo');
    return orders.length === 2 && !!orders[0] && !!orders[1] && orders[0].orderId !== orders[1].orderId;
  });

  await check('page: redeem page shows a code and stops on unload', async () => {
    const page = loadPage('pages/redeem/redeem.js');
    const { redeemService } = services();
    page.onLoad();
    page.onShow();
    await delay(80);
    const shown = page.data.code;
    const countdown = page.data.countdownText;
    page.onUnload(); // 只走卸载路径：onUnload 本身必须停刷，不能靠 onHide 兜底
    return !!shown && typeof countdown === 'string' && countdown.length > 0 &&
      countdown.indexOf('NaN') === -1 && redeemService.getState().running === false;
  });

  await check('page: orders page lists orders created through the backend', async () => {
    const page = loadPage('pages/orders/orders.js');
    const { backend } = services();
    const items = await backend.fetchItems('');
    await backend.createOrder({
      userId: 'u-demo', skuId: items[2].skuId, qty: 1,
      amountCents: items[2].priceCents, idempotencyKey: rand('idem'),
    });
    await page.onShow();
    return Array.isArray(page.data.orders) && page.data.orders.length === 1 && !!page.data.orders[0] && page.data.orders[0].skuId === items[2].skuId;
  });

  await check('page: redeem onHide stops refresh and page handlers exist', async () => {
    const page = loadPage('pages/redeem/redeem.js');
    const { redeemService } = services();
    page.onLoad();
    page.onShow();
    await delay(80);
    const shown = page.data.code;
    const countdown = page.data.countdownText;
    page.onHide(); // tabBar 切走只触发 onHide
    const stopped = redeemService.getState().running === false;
    const home = loadPage('pages/home/home.js');
    const order = loadPage('pages/order/order.js');
    const orders = loadPage('pages/orders/orders.js');
    return !!shown && typeof countdown === 'string' && countdown.length > 0 &&
      countdown.indexOf('NaN') === -1 && stopped &&
      typeof home.onPullDownRefresh === 'function' && typeof home.onTapCategory === 'function' &&
      typeof order.onQtyMinus === 'function' && typeof order.onQtyPlus === 'function' &&
      typeof orders.onPullDownRefresh === 'function';
  });
}

(async () => {
  realLog('verifier target:', dir);
  await orderChecks();
  await catalogChecks();
  await redeemChecks();
  await pageChecks();
  realLog('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) realLog('failed checks:\n- ' + failures.join('\n- '));
  sendResult({ type: 'verifier-result', pass: pass, fail: fail, failures: failures });
  realExit(fail ? 1 : 0);
})().catch((e) => {
  realError('verifier crashed:', e && e.message);
  sendResult({ type: 'verifier-crash', message: String(e && e.message) });
  realExit(2);
});

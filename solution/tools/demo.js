// 一键复现三个用户反馈的问题：node tools/demo.js
// 在初始 workspace 里应看到缺陷现象；修复后三处都应恢复正常。
const path = require('path');
const { loadPage } = require('./harness');

const projectDir = path.join(__dirname, '..');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function scenarioDoubleTap() {
  console.log('\n[场景1] 确认订单页快速双击「提交订单」');
  const page = loadPage(projectDir, 'pages/order/order.js');
  const { backend } = require(path.join(projectDir, 'services/index'));
  const items = await backend.fetchItems('');
  await page.onLoad({ skuId: items[0].skuId });
  const p1 = page.onSubmit();
  const p2 = page.onSubmit(); // 手抖双击
  await Promise.all([p1, p2]);
  const orders = await backend.listOrders('u-demo');
  console.log('  后端实际订单数:', orders.length, orders.length === 1 ? '(正常)' : '(异常：重复下单)');
}

async function scenarioStaleSearch() {
  console.log('\n[场景2] 弱网下连续搜索：先搜「饮品」(慢) 再搜「美食」(快)');
  const page = loadPage(projectDir, 'pages/home/home.js');
  const { backend } = require(path.join(projectDir, 'services/index'));
  backend.setLatency((op, arg) => (op === 'fetchItems' && arg === '饮品' ? 120 : 10));
  await page.onLoad();
  await delay(40);
  page.setData({ keyword: '饮品' });
  const p1 = page.onSearch();
  page.setData({ keyword: '美食' });
  const p2 = page.onSearch();
  await Promise.all([p1, p2]);
  const cats = page.data.items.map((i) => i.category);
  console.log('  最终列表分类:', JSON.stringify(cats),
    cats.every((c) => c === '美食') ? '(正常：显示最新搜索)' : '(异常：旧响应覆盖了新结果)');
  backend.setLatency(20);
}

async function scenarioRedeemLeak() {
  console.log('\n[场景3] 核销码页 onLoad 预热 + onShow 启动，退出后后台是否还在刷码');
  const page = loadPage(projectDir, 'pages/redeem/redeem.js');
  const { backend, redeemService } = require(path.join(projectDir, 'services/index'));
  page.onLoad();
  page.onShow();
  await delay(80);
  console.log('  页面展示的核销码:', page.data.code || '(空)');
  page.onHide();
  page.onUnload();
  console.log('  退出后刷新服务运行状态:', redeemService.getState().running ? '仍在运行' : '已停止');
  // 页面版刷新间隔 15 秒看不出泄漏，这里用同一服务类缩短间隔直测：
  const { createRedeem } = require(path.join(projectDir, 'services/redeemService'));
  let fetches = 0;
  const probe = createRedeem(
    { fetchCode: async () => { fetches += 1; return backend.fetchCode('u-demo'); } },
    { intervalMs: 30 }
  );
  await probe.start(); // onLoad 预热
  await probe.start(); // onShow 启动
  await delay(70);
  probe.stop();        // onUnload
  const before = fetches;
  await delay(110);
  const leaked = fetches - before;
  console.log('  停止后新增刷码请求:', leaked, leaked === 0 ? '(正常)' : '(异常：定时器泄漏，后台还在刷)');
}

(async () => {
  console.log('券集市缺陷复现演示（项目目录:', projectDir + '）');
  await scenarioDoubleTap();
  await scenarioStaleSearch();
  await scenarioRedeemLeak();
  console.log('\n演示结束。验收请运行: node verifier/verify.js <workspace|solution>');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

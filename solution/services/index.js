// services 层装配：页面只依赖这里导出的单例，不直接碰后端细节。
// 接口层（backend）与业务层（orderService / catalogStore / redeemService）
// 分开，方便在 Node 里注入假接口做行为验证。
const { createBackend } = require('./backend');
const { createOrderService } = require('./orderService');
const { createCatalogStore } = require('./catalogStore');
const { createRedeem } = require('./redeemService');

const backend = createBackend();

const session = {
  currentUserId: 'u-demo',
  nickname: '演示用户',
};

const orderService = createOrderService(backend);
const catalogStore = createCatalogStore(backend);
const redeemService = createRedeem(
  { fetchCode: () => backend.fetchCode(session.currentUserId) },
  { intervalMs: 15000 }
);

module.exports = { backend, session, orderService, catalogStore, redeemService };

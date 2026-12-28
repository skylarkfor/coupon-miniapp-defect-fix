// 我的订单：每次进入页面重新拉取，展示状态与金额。
const { backend, session } = require('../../services/index');
const { formatPrice, formatTime } = require('../../utils/format');

const STATUS_TEXT = { paid: '已支付', used: '已核销', refunded: '已退款' };

Page({
  data: { orders: [], loading: false, error: null },

  onShow() {
    return this.loadOrders();
  },

  onPullDownRefresh() {
    this.loadOrders().then(() => wx.stopPullDownRefresh());
  },

  async loadOrders() {
    this.setData({ loading: true, error: null });
    try {
      const list = await backend.listOrders(session.currentUserId);
      this.setData({
        orders: list.map((o) =>
          Object.assign({}, o, {
            amountText: formatPrice(o.amountCents),
            timeText: formatTime(o.createdAt),
            statusText: STATUS_TEXT[o.status] || o.status,
          })
        ),
        loading: false,
      });
    } catch (e) {
      this.setData({ loading: false, error: e.message || '加载失败' });
    }
  },

  onTapRedeem() {
    wx.switchTab({ url: '/pages/redeem/redeem' });
  },
});

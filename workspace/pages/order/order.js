// 确认订单页：选数量、看总价、提交下单。
// intentId 标识「一次购买意图」：进入页面时生成，下单成功后换新，
// 失败重试沿用同一个。防重复提交由 orderService 统一处理，
// 页面只维护按钮的 loading 展示状态。
const { backend, session, orderService } = require('../../services/index');
const { formatPrice } = require('../../utils/format');
const { randomId } = require('../../utils/id');

Page({
  data: {
    product: null,
    qty: 1,
    totalText: '',
    submitting: false,
    loadError: null,
  },

  onLoad(options) {
    this.intentId = randomId('intent');
    this.skuId = options && options.skuId;
    return this.loadProduct();
  },

  async loadProduct() {
    try {
      const product = await backend.getProduct(this.skuId);
      this.setData({ product: product, loadError: null });
      this.syncTotal();
    } catch (e) {
      this.setData({ loadError: e.message || '加载失败' });
    }
  },

  syncTotal() {
    const p = this.data.product;
    if (!p) return;
    this.setData({ totalText: formatPrice(p.priceCents * this.data.qty) });
  },

  onQtyMinus() {
    if (this.data.qty > 1) {
      this.setData({ qty: this.data.qty - 1 });
      this.syncTotal();
    }
  },

  onQtyPlus() {
    const p = this.data.product;
    if (p && this.data.qty < p.stock) {
      this.setData({ qty: this.data.qty + 1 });
      this.syncTotal();
    }
  },

  async onSubmit() {
    const p = this.data.product;
    if (!p) return null;
    this.setData({ submitting: true });
    try {
      const order = await orderService.submit({
        userId: session.currentUserId,
        skuId: p.skuId,
        qty: this.data.qty,
        amountCents: p.priceCents * this.data.qty,
        intentId: this.intentId,
      });
      // 本次购买意图已完成，下一次购买（哪怕同款）是新的意图。
      this.intentId = randomId('intent');
      wx.showToast({ title: '下单成功', icon: 'success' });
      wx.navigateTo({ url: '/pages/orders/orders' });
      return order;
    } catch (e) {
      // 失败保留 intentId，用户点重试仍是同一次购买意图。
      wx.showToast({ title: e.message || '下单失败，请重试', icon: 'none' });
      return null;
    } finally {
      this.setData({ submitting: false });
    }
  },
});

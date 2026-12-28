// 首页：优惠券列表 + 搜索。列表状态统一走 catalogStore，
// 页面只负责把 store 状态同步到 data 并处理跳转。
const { catalogStore } = require('../../services/index');
const { formatPrice } = require('../../utils/format');

Page({
  data: {
    keyword: '',
    items: [],
    loading: false,
    error: null,
    categories: ['全部', '饮品', '美食', '影音', '出行'],
    activeCategory: '全部',
  },

  onLoad() {
    this.refreshList('');
  },

  onPullDownRefresh() {
    this.refreshList(this.data.keyword).then(() => wx.stopPullDownRefresh());
  },

  onSearchInput(e) {
    this.setData({ keyword: e.detail.value });
  },

  onSearch() {
    return this.refreshList(this.data.keyword);
  },

  onTapCategory(e) {
    const cat = e.currentTarget.dataset.cat;
    this.setData({ activeCategory: cat, keyword: cat === '全部' ? '' : cat });
    return this.refreshList(cat === '全部' ? '' : cat);
  },

  async refreshList(query) {
    this.setData({ loading: true, error: null });
    const state = await catalogStore.refresh(query);
    this.setData({
      items: state.items.map((p) => Object.assign({}, p, { priceText: formatPrice(p.priceCents) })),
      loading: state.loading,
      error: state.error,
    });
    return state;
  },

  onTapItem(e) {
    const skuId = e.currentTarget.dataset.sku;
    wx.navigateTo({ url: '/pages/order/order?skuId=' + skuId });
  },
});

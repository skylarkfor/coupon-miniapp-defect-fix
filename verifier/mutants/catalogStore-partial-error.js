// 残缺实现样本：只丢弃旧成功响应，旧错误仍覆盖新状态。verifier 必须判 FAIL。
function createCatalogStore(api) {
  let state = { items: [], loading: false, error: null, query: '' };
  let seq = 0;
  return {
    async refresh(query) {
      const my = ++seq;
      state = Object.assign({}, state, { loading: true, query: query || '' });
      try {
        const items = await api.fetchItems(query);
        if (my !== seq) return state;
        state = { items: items, loading: false, error: null, query: query || '' };
      } catch (e) {
        state = Object.assign({}, state, { loading: false, error: (e && e.message) || '加载失败' });
      }
      return state;
    },
    getState() { return state; },
  };
}
module.exports = { createCatalogStore };

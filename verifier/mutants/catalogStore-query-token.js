// 残缺 W：用 query 字符串作竞态令牌，同 query 重叠旧结果覆盖。verifier 应判 FAIL。
function createCatalogStore(api) {
  let state = { items: [], loading: false, error: null, query: '' };
  let latestQuery = null;
  return {
    async refresh(query) {
      latestQuery = query || '';
      state = Object.assign({}, state, { loading: true, query: query || '' });
      try {
        const items = await api.fetchItems(query);
        if ((query || '') !== latestQuery) return state;
        state = { items: items, loading: false, error: null, query: query || '' };
      } catch (e) {
        if ((query || '') !== latestQuery) return state;
        state = Object.assign({}, state, { loading: false, error: (e && e.message) || '加载失败' });
      }
      return state;
    },
    getState() { return state; },
  };
}
module.exports = { createCatalogStore };

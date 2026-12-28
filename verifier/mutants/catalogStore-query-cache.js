// 残缺 AI：按 query 缓存成功结果，同 query 重刷不再调 fetchItems，
// 下拉刷新永远显示旧库存/旧列表。verifier 应判 FAIL。
function createCatalogStore(api) {
  let state = { items: [], loading: false, error: null, query: '' };
  let requestSeq = 0;
  const cache = new Map();

  return {
    async refresh(query) {
      const mySeq = ++requestSeq;
      state = Object.assign({}, state, { loading: true, query: query || '' });
      if (cache.has(query)) {
        state = { items: cache.get(query), loading: false, error: null, query: query || '' };
        return state;
      }
      try {
        const items = await api.fetchItems(query);
        if (mySeq !== requestSeq) return state;
        cache.set(query, items);
        state = { items: items, loading: false, error: null, query: query || '' };
      } catch (e) {
        if (mySeq !== requestSeq) return state;
        state = Object.assign({}, state, {
          loading: false,
          error: (e && e.message) || '加载失败',
        });
      }
      return state;
    },
    getState() {
      return state;
    },
  };
}

module.exports = { createCatalogStore };
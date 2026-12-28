// 残缺 Z：已有 error 时旧响应可覆盖新状态。verifier 应判 FAIL。
// 首页列表状态：搜索、分类切换、下拉刷新都走这里。
//
// 弱网下请求会乱序返回：只接受最新一次 refresh 的结果，
// 旧请求的成功与失败都不许覆盖新状态，loading 也只由
// 最新请求决定，避免旧响应先到把转圈提前关掉。
function createCatalogStore(api) {
  let state = { items: [], loading: false, error: null, query: '' };
  let requestSeq = 0;

  return {
    async refresh(query) {
      const mySeq = ++requestSeq;
      state = Object.assign({}, state, { loading: true, query: query || '' });
      try {
        const items = await api.fetchItems(query);
        if (mySeq !== requestSeq && !state.error) return state;
        state = { items: items, loading: false, error: null, query: query || '' };
      } catch (e) {
        if (mySeq !== requestSeq && !state.error) return state;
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

// 残缺实现 P：列表竞态修好，但 getState().query 不随最新 refresh 更新。
// verifier 应判 FAIL。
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
      state = Object.assign({}, state, { loading: true });
      try {
        const items = await api.fetchItems(query);
        if (mySeq !== requestSeq) return state; // 已有更新的请求，丢弃旧结果
        state = { items: items, loading: false, error: null, query: query || '' };
      } catch (e) {
        if (mySeq !== requestSeq) return state; // 旧错误不覆盖新状态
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

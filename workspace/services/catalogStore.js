// 首页列表状态：搜索、分类切换、下拉刷新都走这里，
// 页面订阅 getState() 的结果渲染。弱网时请求可能乱序返回。
function createCatalogStore(api) {
  let state = { items: [], loading: false, error: null, query: '' };

  return {
    async refresh(query) {
      state = Object.assign({}, state, { loading: true, query: query || '' });
      try {
        const items = await api.fetchItems(query);
        state = { items: items, loading: false, error: null, query: query || '' };
      } catch (e) {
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

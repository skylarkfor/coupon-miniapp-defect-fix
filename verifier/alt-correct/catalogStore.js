// 另一套正确实现：用 token 对象身份而非序号判断最新请求。
function createCatalogStore(api) {
  let state = { items: [], loading: false, error: null, query: '' };
  let current = null;
  return {
    refresh(query) {
      const token = {};
      current = token;
      state = Object.assign({}, state, { loading: true, query: query || '' });
      let fetched;
      try { fetched = api.fetchItems(query); } catch (e) { fetched = Promise.reject(e); }
      return Promise.resolve(fetched)
        .then((items) => {
          if (current !== token) return state;
          state = { items: items, loading: false, error: null, query: query || '' };
          return state;
        })
        .catch((e) => {
          if (current !== token) return state;
          state = Object.assign({}, state, { loading: false, error: (e && e.message) || '加载失败' });
          return state;
        });
    },
    getState() { return state; },
  };
}
module.exports = { createCatalogStore };

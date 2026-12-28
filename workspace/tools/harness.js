// Node 侧小程序运行替身：模拟 Page / App / wx / getApp，
// 让页面逻辑可以在没有微信开发者工具时直接跑起来复现问题。
// 用法见 tools/demo.js。
const path = require('path');

function bustCache(dir) {
  const root = path.resolve(dir);
  Object.keys(require.cache).forEach((key) => {
    if (key.indexOf(root) === 0) delete require.cache[key];
  });
}

function createWxStub() {
  const calls = [];
  const record = (name) => (opts) => {
    calls.push({ name: name, opts: opts || {} });
    if (opts && typeof opts.success === 'function') opts.success({});
  };
  return {
    calls: calls,
    navigateTo: record('navigateTo'),
    switchTab: record('switchTab'),
    navigateBack: record('navigateBack'),
    showToast: record('showToast'),
    showModal: record('showModal'),
    stopPullDownRefresh: record('stopPullDownRefresh'),
    setStorageSync: function () {},
    getStorageSync: function () { return ''; },
  };
}

// 加载一个页面并实例化：返回页面实例（带 data / setData 与全部生命周期方法）。
function loadPage(projectDir, pageRelPath) {
  bustCache(projectDir);
  let pageConfig = null;
  global.Page = (config) => { pageConfig = config; };
  global.App = () => {};
  global.getApp = () => ({ globalData: {} });
  global.wx = createWxStub();
  require(path.join(path.resolve(projectDir), pageRelPath));
  if (!pageConfig) throw new Error('页面未调用 Page(): ' + pageRelPath);
  const instance = Object.assign({}, pageConfig);
  instance.data = JSON.parse(JSON.stringify(pageConfig.data || {}));
  instance.setData = function (patch) {
    Object.assign(this.data, patch);
  };
  instance.wxCalls = global.wx.calls;
  return instance;
}

module.exports = { loadPage, createWxStub, bustCache };

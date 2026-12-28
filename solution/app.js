// 券集市小程序入口：全局只放会话信息，业务状态都在 services 层。
const { session } = require('./services/index');

App({
  globalData: {
    currentUserId: session.currentUserId,
    nickname: session.nickname,
  },
  onLaunch() {
    // 真实环境这里会做 wx.login 换登录态；演示版直接用内置演示用户。
    this.globalData.launchedAt = Date.now();
  },
});

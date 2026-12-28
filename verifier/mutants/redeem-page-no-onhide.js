// 残缺 X：核销页删 onHide，切 Tab 后台继续刷码。verifier 应判 FAIL。
// 核销码页：展示短时有效的核销码，定时自动刷新。
// onLoad 先预热拉一次码，onShow 正式启动刷新，
// 页面隐藏/卸载时停止，避免后台空转耗电与流量。
const { redeemService } = require('../../services/index');
const { formatCountdown } = require('../../utils/format');

Page({
  data: { code: '', countdownText: '', hint: '正在获取核销码…' },

  onLoad() {
    redeemService.start();
  },

  onShow() {
    redeemService.setOnUpdate((code, expiresAt) => {
      this.setData({
        code: code || '',
        countdownText: code ? formatCountdown(expiresAt - Date.now()) : '',
        hint: code ? '请向店员出示此码' : '核销码获取失败，正在重试…',
      });
    });
    redeemService.start();
    const current = redeemService.getCode();
    if (current) this.setData({ code: current, hint: '请向店员出示此码' });
  },


  onUnload() {
    redeemService.stop();
  },

  onTapRefresh() {
    redeemService.start();
  },
});

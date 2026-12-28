// 金额与时间展示格式化。金额全程以「分」为单位存储，避免浮点误差。

function formatPrice(cents) {
  const yuan = (cents / 100).toFixed(2);
  return '¥' + yuan;
}

function formatCountdown(ms) {
  if (ms <= 0) return '已过期';
  const totalSec = Math.ceil(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m > 0) return m + '分' + (s < 10 ? '0' : '') + s + '秒后过期';
  return s + '秒后过期';
}

function formatTime(ts) {
  const d = new Date(ts);
  const pad = (n) => (n < 10 ? '0' : '') + n;
  return (
    d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
  );
}

module.exports = { formatPrice, formatCountdown, formatTime };

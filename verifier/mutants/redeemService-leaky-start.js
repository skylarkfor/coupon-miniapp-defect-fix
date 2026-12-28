// 残缺实现 C：过期与 stop 清理都做了，但 start 不幂等：
// 重复 start 覆盖定时器句柄，stop 只能清掉最后一个，先前的定时器泄漏。
// verifier 应判 FAIL。
function createRedeem(api, opts) {
  const options = opts || {};
  const intervalMs = options.intervalMs || 15000;
  let code = null;
  let expiresAt = 0;
  let timer = null;
  let running = false;
  let onUpdate = options.onUpdate || null;
  function getCode(now) {
    const t = now == null ? Date.now() : now;
    return code && t < expiresAt ? code : null;
  }
  async function refresh() {
    try {
      const r = await api.fetchCode();
      if (!running) return getCode();
      code = r.code;
      expiresAt = r.expiresAt;
      if (onUpdate) onUpdate(code, expiresAt);
    } catch (e) {
      if (onUpdate) onUpdate(getCode(), expiresAt);
    }
    return getCode();
  }
  return {
    start() {
      running = true;
      timer = setInterval(refresh, intervalMs);
      if (timer.unref) timer.unref();
      return refresh();
    },
    stop() {
      running = false;
      if (timer) { clearInterval(timer); timer = null; }
    },
    getCode: getCode,
    getState() { return { code: getCode(), expiresAt: expiresAt, running: running }; },
    setOnUpdate(fn) { onUpdate = fn; },
  };
}
module.exports = { createRedeem };

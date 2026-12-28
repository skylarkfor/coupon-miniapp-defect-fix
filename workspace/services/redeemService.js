// 核销码刷新服务：进入核销页后定时向服务端取新码，
// 离开页面时停止。码有短时有效期，过期后不应再展示。
function createRedeem(api, opts) {
  const options = opts || {};
  const intervalMs = options.intervalMs || 15000;
  let code = null;
  let expiresAt = 0;
  let timer = null;
  let running = false;
  let onUpdate = options.onUpdate || null;

  async function refresh() {
    try {
      const r = await api.fetchCode();
      code = r.code;
      expiresAt = r.expiresAt;
    } catch (e) {
      // 拉取失败先清掉旧码，避免用户拿着失效的码去核销。
      code = null;
      expiresAt = 0;
      throw e;
    }
    if (onUpdate) onUpdate(code, expiresAt);
    return code;
  }

  return {
    async start() {
      running = true;
      const current = await refresh();
      timer = setInterval(() => {
        refresh().catch(() => {});
      }, intervalMs);
      if (timer.unref) timer.unref();
      return current;
    },
    stop() {
      running = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    getCode(now) {
      return code;
    },
    getState() {
      return { code: code, expiresAt: expiresAt, running: running };
    },
    setOnUpdate(fn) {
      onUpdate = fn;
    },
  };
}

module.exports = { createRedeem };

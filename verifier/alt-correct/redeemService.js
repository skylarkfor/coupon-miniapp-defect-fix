// 另一套正确实现：session 对象 + 刷新序号，interval 定时（首刷挂死也继续重试），
// 并发 start 共享首刷 Promise，onUpdate 统一过滤过期码。
function createRedeem(api, opts) {
  const options = opts || {};
  const intervalMs = options.intervalMs || 15000;
  let session = null;
  let code = null;
  let expiresAt = 0;
  let onUpdate = options.onUpdate || null;
  function getCode(now) {
    const t = now == null ? Date.now() : now;
    return code && t < expiresAt ? code : null;
  }
  function refresh(s) {
    const seq = ++s.seq;
    return Promise.resolve()
      .then(() => api.fetchCode())
      .then((r) => {
        if (session !== s || seq !== s.seq) return getCode();
        code = r.code;
        expiresAt = r.expiresAt;
        if (onUpdate) onUpdate(getCode(), expiresAt);
        return getCode();
      })
      .catch(() => {
        if (session === s && seq === s.seq && onUpdate) onUpdate(getCode(), expiresAt);
        return getCode();
      });
  }
  return {
    start() {
      if (session) return session.startPromise;
      const s = { timer: null, seq: 0, startPromise: null };
      session = s;
      s.timer = setInterval(() => { refresh(s); }, intervalMs);
      if (s.timer.unref) s.timer.unref();
      s.startPromise = refresh(s);
      return s.startPromise;
    },
    stop() {
      if (session && session.timer) clearInterval(session.timer);
      session = null;
    },
    getCode: getCode,
    getState() { return { code: getCode(), expiresAt: expiresAt, running: !!session }; },
    setOnUpdate(fn) { onUpdate = fn; },
  };
}
module.exports = { createRedeem };

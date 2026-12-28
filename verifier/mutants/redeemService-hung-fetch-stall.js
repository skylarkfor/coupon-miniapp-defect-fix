// 残缺 AG：首刷挂死时定时器不启动，刷新停摆。verifier 应判 FAIL。
// 核销码刷新服务：进入核销页后定时向服务端取新码，离开时停止。
//
// 约定：start 幂等且并发调用共享同一次首刷 Promise；stop 幂等，
// 停后不再发请求，停前在途响应（包括 stop 后又 start 的旧会话响应）
// 不回写；重叠刷新只认最新一次；getCode 与 onUpdate 都过滤过期码；
// 刷新失败保留未过期旧码并回调 onUpdate（过期则回调 null 清页面）。
function createRedeem(api, opts) {
  const options = opts || {};
  const intervalMs = options.intervalMs || 15000;
  let code = null;
  let expiresAt = 0;
  let timer = null;
  let running = false;
  let generation = 0;
  let refreshSeq = 0;
  let startPromise = null;
  let onUpdate = options.onUpdate || null;
  function getCode(now) {
    const t = now == null ? Date.now() : now;
    return code && t < expiresAt ? code : null;
  }
  async function refresh(gen) {
    const seq = ++refreshSeq;
    try {
      const r = await api.fetchCode();
      if (!running || gen !== generation || seq !== refreshSeq) return getCode();
      code = r.code;
      expiresAt = r.expiresAt;
      if (onUpdate) onUpdate(getCode(), expiresAt);
    } catch (e) {
      if (running && gen === generation && seq === refreshSeq && onUpdate) onUpdate(getCode(), expiresAt);
    }
    return getCode();
  }
  return {
    start() {
      if (running) return startPromise || Promise.resolve(getCode());
      running = true;
      const gen = generation;
      startPromise = refresh(gen).then((c) => {
        if (running && gen === generation) {
          timer = setInterval(() => { refresh(gen); }, intervalMs);
          if (timer.unref) timer.unref();
        }
        return c;
      });
      return startPromise;
    },
    stop() {
      running = false;
      generation += 1;
      refreshSeq += 1;
      startPromise = null;
      if (timer) { clearInterval(timer); timer = null; }
    },
    getCode: getCode,
    getState() { return { code: getCode(), expiresAt: expiresAt, running: running }; },
    setOnUpdate(fn) { onUpdate = fn; },
  };
}
module.exports = { createRedeem };

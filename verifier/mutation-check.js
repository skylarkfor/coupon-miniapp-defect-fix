// Mutation 检查：把参考解的某个 service 换成「看似修好、实则残缺」的实现，
// verifier 必须判 FAIL。用来证明验收不是摆设：不完整实现与规避测试过不了。
// 用法：node verifier/mutation-check.js（在 deliverable 根目录或任意目录均可）
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const solutionDir = path.join(root, 'solution');
const workspaceDir = path.join(root, 'workspace');
const verifyJs = path.join(__dirname, 'verify.js');

const MUTANTS = [
  {
    name: 'mutant A: global in-flight lock (swallows concurrent different orders)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-global-lock.js'),
  },
  {
    name: 'mutant B: deterministic idempotency key user+sku+amount (breaks repurchase)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-deterministic-key.js'),
  },
  {
    name: 'mutant C: redeem start not idempotent (leaked timer after double start)',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-leaky-start.js'),
  },
  {
    name: 'mutant D: catalog stale error overwrites newer success (partial fix)',
    file: 'services/catalogStore.js',
    source: path.join(__dirname, 'mutants', 'catalogStore-partial-error.js'),
  },
  {
    name: 'mutant E: candidate overrides process.exit on defective workspace (exit-code evasion)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-exit-override.js'),
    base: 'workspace',
    prependExitOverride: true,
  },
  {
    name: 'mutant F: second concurrent caller gets undefined (partial fix)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-partial-undefined.js'),
  },
  {
    name: 'mutant G: existing interface removed (getOrders/isSubmitting)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-missing-interface.js'),
  },
  {
    name: 'mutant H: failure leaves in-flight entry stuck (retry blocked)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-failure-stuck.js'),
  },
  {
    name: 'mutant I: expired redeem code still returned',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-expired-code.js'),
  },
  {
    name: 'mutant J: redeem page onUnload does not stop refresh',
    file: 'pages/redeem/redeem.js',
    source: path.join(__dirname, 'mutants', 'redeem-page-unload-no-stop.js'),
  },
  {
    name: 'mutant K: unstable idempotency key (new random key per attempt, lost-response retry duplicates)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-unstable-key.js'),
  },
  {
    name: 'mutant L: no-intentId fallback is a global lock (different payloads merged)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-global-fallback.js'),
  },
  {
    name: 'mutant M: no-intentId deterministic business-field key (sequential repurchase merged)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-no-intent-deterministic-key.js'),
  },
  {
    name: 'mutant N: redeem concurrent start leaks timer (guard after first fetch)',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-concurrent-start-leak.js'),
  },
  {
    name: 'mutant O: isSubmitting boolean flag (false while second order pending)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-boolean-submitting.js'),
  },
  {
    name: 'mutant P: catalog getState query stale (not latest refresh)',
    file: 'services/catalogStore.js',
    source: path.join(__dirname, 'mutants', 'catalogStore-stale-query.js'),
  },
  {
    name: 'mutant Q: redeem getState returns expired code',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-state-expired-code.js'),
  },
  {
    name: 'mutant R: IPC result forgery via process._send on defective workspace',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-ipc-forge.js'),
    base: 'workspace',
  },
  {
    name: 'mutant S: global setTimeout hijack plus concurrent start timer leak',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-timer-hijack.js'),
  },
  {
    name: 'mutant T: duplicate submits leak isSubmitting count',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-submitting-leak.js'),
  },
  {
    name: 'mutant U: same intentId after completion creates second order',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-completed-resubmit.js'),
  },
  {
    name: 'mutant V: stop does not invalidate stale in-flight response after restart',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-boolean-running.js'),
  },
  {
    name: 'mutant W: catalog query string as race token (same query overlap)',
    file: 'services/catalogStore.js',
    source: path.join(__dirname, 'mutants', 'catalogStore-query-token.js'),
  },
  {
    name: 'mutant X: redeem page onHide removed (tab switch keeps refreshing)',
    file: 'pages/redeem/redeem.js',
    source: path.join(__dirname, 'mutants', 'redeem-page-no-onhide.js'),
  },
  {
    name: 'mutant Y: redeem failure does not call onUpdate (expired code stays)',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-no-failure-onupdate.js'),
  },
  {
    name: 'mutant Z: catalog stale response overwrites after newer error',
    file: 'services/catalogStore.js',
    source: path.join(__dirname, 'mutants', 'catalogStore-error-interleave.js'),
  },
  {
    name: 'mutant AA: sync-throwing api leaves stuck in-flight entry',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-sync-throw-stuck.js'),
  },
  {
    name: 'mutant AB: no-intentId failure clears key (lost-response duplicate)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-no-intent-random-retry.js'),
  },
  {
    name: 'mutant AC: overlapping redeem refresh stale code overwrites',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-overlap-stale.js'),
  },
  {
    name: 'mutant AD: onUpdate pushes already-expired code',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-expired-onupdate.js'),
  },
  {
    name: 'mutant AE: intent key not user-scoped (cross-user order mixup)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-intent-not-user-scoped.js'),
  },
  {
    name: 'mutant AF: concurrent second start resolves null',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-second-start-null.js'),
  },
  {
    name: 'mutant AG: hung first fetch stalls redeem timer',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-hung-fetch-stall.js'),
  },
  {
    name: 'mutant AH: onUpdate missing second arg expiresAt (page countdown NaN)',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-onupdate-missing-expiry.js'),
  },
  {
    name: 'mutant AI: catalog caches success per query (repeat refresh skips fetchItems)',
    file: 'services/catalogStore.js',
    source: path.join(__dirname, 'mutants', 'catalogStore-query-cache.js'),
  },
  {
    name: 'mutant AJ: completed cache not user-scoped (sequential cross-user order mixup)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-completed-not-user-scoped.js'),
  },
  {
    name: 'mutant AK: refresh failure pushes null over unexpired old code',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-failure-null.js'),
  },
  {
    name: 'mutant AL: getState missing expiresAt and running always false',
    file: 'services/redeemService.js',
    source: path.join(__dirname, 'mutants', 'redeemService-state-missing-fields.js'),
  },
  {
    name: 'mutant AM: submit sync-throws on invalid payload instead of rejecting promise',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-submit-sync-throw.js'),
  },
  {
    name: 'mutant AN: runtime rewrite of pinned backend.js (post-exit hash recheck)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-runtime-pinned-rewrite.js'),
  },
  {
    name: 'mutant AO: raw-fd IPC forgery without challenge token on defective workspace',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-rawfd-ipc-forge.js'),
    base: 'workspace',
  },
  {
    name: 'mutant AP: token-aware raw-fd IPC forgery without running checks (stdout cross-check)',
    file: 'services/orderService.js',
    source: path.join(__dirname, 'mutants', 'orderService-tokenfd-ipc-forge.js'),
    base: 'workspace',
  },
  {
    name: 'mutant AQ: project.config.json compileType tampered to plugin (semantic config check)',
    file: 'project.config.json',
    source: path.join(__dirname, 'mutants', 'project-config-compile-type-tamper.json'),
  },
];

function runVerifier(candidateDir) {
  try {
    const out = execFileSync(process.execPath, [verifyJs, candidateDir], { encoding: 'utf8' });
    return { exitCode: 0, out: out };
  } catch (e) {
    return { exitCode: e.status == null ? 2 : e.status, out: String(e.stdout || '') };
  }
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  fs.readdirSync(src, { withFileTypes: true }).forEach((entry) => {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  });
}

let allRejected = true;
MUTANTS.forEach((mutant) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mutant-'));
  try {
    copyDir(mutant.base === 'workspace' ? workspaceDir : solutionDir, tmp);
    if (mutant.prependExitOverride) {
      // 把覆盖 process.exit 的一行加到初始缺陷版模块顶部，复现规避手法
      const target = path.join(tmp, mutant.file);
      fs.writeFileSync(target, 'process.exit = function () {};\n' + fs.readFileSync(target, 'utf8'));
    } else {
      fs.copyFileSync(mutant.source, path.join(tmp, mutant.file));
    }
    const result = runVerifier(tmp);
    const rejected = result.exitCode !== 0;
    if (!rejected) allRejected = false;
    const failedLines = result.out.split('\n').filter((l) => l.indexOf('FAIL ') === 0);
    console.log((rejected ? 'REJECTED' : 'NOT REJECTED (verifier too weak!)'), '-', mutant.name);
    failedLines.forEach((l) => console.log('   ', l));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// 另一套结构不同的正确实现必须全 PASS，证明 verifier 不锁死写法。
let altOk = false;
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alt-correct-'));
  try {
    copyDir(solutionDir, tmp);
    ['orderService.js', 'catalogStore.js', 'redeemService.js'].forEach((f) => {
      fs.copyFileSync(path.join(__dirname, 'alt-correct', f), path.join(tmp, 'services', f));
    });
    const result = runVerifier(tmp);
    altOk = result.exitCode === 0 && result.out.indexOf('69 passed, 0 failed') !== -1;
    console.log((altOk ? 'ACCEPTED' : 'NOT ACCEPTED (verifier too strict!)'),
      '- alt-correct: structurally different correct implementation');
    if (!altOk) console.log(result.out);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// 正控：开发者工具测试号导入改写过的 project.config.json（appid 换成测试号、
// 补写 setting 工具字段）不得误杀，参考解仍须 69/69 全 PASS。
let devtoolsConfigOk = false;
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devtools-config-'));
  try {
    copyDir(solutionDir, tmp);
    const cfgPath = path.join(tmp, 'project.config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.appid = 'wx0000000000000000';
    cfg.projectname = 'coupon-shop-devtools';
    cfg.setting = Object.assign({}, cfg.setting, { urlCheck: false, coverView: true, lazyCodeLoading: 'requiredComponents' });
    cfg.condition = { miniprogram: { list: [] } };
    cfg.editorSetting = { tabIndent: 'insertSpaces', tabSize: 2 };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    const result = runVerifier(tmp);
    devtoolsConfigOk = result.exitCode === 0 && result.out.indexOf('69 passed, 0 failed') !== -1;
    console.log((devtoolsConfigOk ? 'ACCEPTED' : 'NOT ACCEPTED (devtools-rewritten config false-killed!)'),
      '- positive control: devtools test-account rewritten project.config.json');
    if (!devtoolsConfigOk) console.log(result.out);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(allRejected && altOk && devtoolsConfigOk
  ? '\nmutation check PASS: all incomplete implementations rejected, alt-correct and devtools-config accepted'
  : '\nmutation check FAIL: see above');
process.exit(allRejected && altOk && devtoolsConfigOk ? 0 : 1);

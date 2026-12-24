// 業連の自動送信：実績ボードの画像を作って、Apps Script（実績ボードの本体）へ渡す。チャットワークへ送るのは Apps Script 側。
// 動かすのは .github/workflows/gyoren.yml（決まった時刻の少し前に起きて、時刻まで待ってから作る）。
//
// 環境変数
//   SLOT            commit（当日コミット業連 11:30）／h14（14時業連）／h18（18時業連）／last（ラスト業連 21:30）
//   TARGET          送る時刻（日本時間の HH:MM）。空なら待たずにすぐ作る
//   GYOREN_AUTO_KEY Apps Script 側と同じ合言葉（GitHub の Secrets）
//   DRY             '1' なら送らない（画像を作って、Apps Script に「受け取れたか」だけ確かめる）
//   PW_DIR          playwright を入れたフォルダ
//   SELFTEST        '1' なら、Apps Script を呼ばずに画像づくりだけを試す（当日コミットなしの画像。どこにも送らない）
//   手元での確認用：GYOREN_MOCK_PLAN（Apps Script の代わりに使う JSON ファイル）、GYOREN_OUT（画像の保存先）、GYOREN_CHANNEL（msedge など）
//
// ログには、メンバーの名前や数字を出さない（このリポジトリは公開なので、ログも公開される）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(ROOT, 'public');
const SLOT = process.env.SLOT || '';
const DRY = process.env.DRY === '1';
const MOCK = process.env.GYOREN_MOCK_PLAN || '';
const SELFTEST = process.env.SELFTEST === '1';
const MAX_LATE_MIN = 60;                 // 起きるのがこれより遅れたら、その回は送らない
const MAX_BYTES = 4.5 * 1024 * 1024;     // チャットワークの上限（5MB）より少し小さく

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Apps Script の住所は、ボードの画面（public/sales-board.html）に書いてある物と同じ
function endpoint() {
  const html = fs.readFileSync(path.join(PUBLIC, 'sales-board.html'), 'utf8');
  const m = html.match(/window\.NNE_API = "(https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec)"/);
  if (!m) throw new Error('Apps Script の住所を見つけられませんでした');
  return m[1];
}

async function call(action, extra = {}) {
  if (SELFTEST) return action === 'plan' ? { ok: true, go: true, commits: [], off: null, commitOnly: SLOT === 'commit' } : { ok: true, sent: false, dry: true };
  if (MOCK) return action === 'plan' ? JSON.parse(fs.readFileSync(MOCK, 'utf8')) : { ok: true, sent: false, dry: true, mock: true };
  const key = process.env.GYOREN_AUTO_KEY;
  if (!key) throw new Error('GYOREN_AUTO_KEY が設定されていません');
  const res = await fetch(endpoint(), {
    method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, key, slot: SLOT, dry: DRY, ...(action === 'plan' && DRY && process.env.TEST_DISPATCH === '1' ? { testDispatch: true } : {}), ...extra }),
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`Apps Script の応答を読めませんでした（${res.status}）`); }
}

// 日本時間の今日の HH:MM までの残り（ミリ秒）。過ぎていれば負
function msUntil(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 3600 * 1000);
  const target = Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate(), h, m) - 9 * 3600 * 1000;
  return target - now.getTime();
}

function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const server = http.createServer((req, res) => {
    const p = path.join(PUBLIC, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(PUBLIC) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

async function shoot(plan, scale) {
  const require = createRequire(path.join(process.env.PW_DIR || ROOT, 'x.js'));
  let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
  const server = await serve();
  const browser = await pw.chromium.launch(process.env.GYOREN_CHANNEL ? { channel: process.env.GYOREN_CHANNEL } : {});
  try {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: scale, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', colorScheme: 'light' });
    const page = await ctx.newPage();
    const auto = { commits: plan.commits || [], off: plan.off || null, targets: plan.targets || {}, targetFirsts: plan.targetFirsts || {}, commitOnly: !!plan.commitOnly };
    await page.addInitScript(a => { window.NNE_AUTO = a; }, auto);
    await page.goto(`http://127.0.0.1:${server.address().port}/sales-board.html`, { waitUntil: 'load' });
    await page.waitForSelector('html[data-nne-rendered]', { timeout: 90000 });   // 本番の数字が出るまで待つ
    await page.waitForTimeout(800);
    const cols = await page.evaluate(() => window.NNE_SHOT());
    if (!cols) throw new Error('ボードにメンバーの列が出ませんでした');
    await page.evaluate(() => document.fonts.ready.then(() => true));
    // 日本語の字が入っているか（入っていないと、画像の字が□になる）
    const jp = await page.evaluate(() => { const c = document.createElement('canvas').getContext('2d'); c.font = '40px sans-serif'; const a = c.measureText('必達').width; c.font = '40px serif'; return a > 60 && c.measureText('必達').width > 60 && document.fonts.check('700 20px "Noto Serif CJK JP"'); });
    if (process.env.CI && !jp) throw new Error('日本語の字が入っていません');
    await page.waitForTimeout(300);
    const png = await page.locator('body').screenshot({ type: 'png' });
    return { png, cols };
  } finally {
    await browser.close();
    server.close();
  }
}

async function main() {
  if (!['commit', 'h14', 'h18', 'last'].includes(SLOT)) throw new Error('SLOT が正しくありません');
  log(`種類=${SLOT} 送らない確認=${DRY}`);
  // 合言葉をまだ入れていない間は、何もしないで終わる（失敗の知らせを毎回出さないため）
  if (!SELFTEST && !MOCK && !process.env.GYOREN_AUTO_KEY) { log('GYOREN_AUTO_KEY がまだ設定されていないので、何もしません'); return; }
  const target = process.env.TARGET || '';
  if (target) {
    const left = msUntil(target);
    if (left < -MAX_LATE_MIN * 60000) { log(`起きるのが ${Math.round(-left / 60000)} 分遅れたので、この回は送りません`); return; }
    // 日付が変わってから起きた時（前の日の分が大きく遅れた時）は、今日の時刻まで待たずに終わる
    if (left > 45 * 60000) { log(`時刻まで ${Math.round(left / 60000)} 分もあるので、この回は送りません（遅れて起きた回）`); return; }
    // 早く起きた時：まず送る必要があるかを確かめ、要らなければ待たずに終わる
    const first = await call('plan');
    if (!first.ok) throw new Error(first.error || 'plan に失敗');
    if (!first.go) { log(`送りません：${first.reason}`); return; }
    const wait = msUntil(target) - 15000;   // 画像づくりと送信に15秒ほどかかる（実測）
    if (wait > 0) { log(`${target} まで ${Math.round(wait / 1000)} 秒待ちます`); await sleep(wait); }
  }
  const plan = await call('plan');           // 作る直前のデータで作る
  if (plan.clock) log('時刻の役：' + JSON.stringify(plan.clock));   // 名前や数字は入っていない
  if (!plan.ok) throw new Error(plan.error || 'plan に失敗');
  if (!plan.go) { log(`送りません：${plan.reason}`); return; }
  let shot = await shoot(plan, 2);
  if (shot.png.length > MAX_BYTES) shot = await shoot(plan, 1);   // 大きすぎる時は、粗くして作り直す
  log(`画像を作りました：${shot.png.length} バイト、列 ${shot.cols}`);
  if (process.env.GYOREN_OUT) fs.writeFileSync(process.env.GYOREN_OUT, shot.png);
  const res = await call('send', { image: shot.png.toString('base64') });
  if (!res.ok) throw new Error(res.error || 'send に失敗');
  log(res.sent ? `送りました（小さい画像つき=${!!res.preview}）` : `送っていません：${res.dry ? '送らない確認' : res.reason}`);
}

main().catch(e => { console.error('失敗：' + (e && e.message ? e.message : e)); process.exit(1); });

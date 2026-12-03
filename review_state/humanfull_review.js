#!/usr/bin/env node
// 全量opus复核human档:opus批量判每条达不达标(score+ok);不达标的opus单条重译(校验占位符/JSON),
// 写回DB,route降级spot。可续跑(进度文件记已处理id)。
const fs = require('fs');
const http = require('http');
const S = require('/Users/zhaoxinxin/x-content-factory/translation-settings.json');
const DBPATH = '/Users/zhaoxinxin/x-content-factory/translation-db.json';
const TID = 'task_1795768026263';
const PROG = '/Users/zhaoxinxin/x-content-factory/review_state/humanfull_progress.json';
const LANGNAME = { 'zh-TW': '繁体中文(台湾,台灣用詞不要大陆腔)', 'ko-KR': '韩语(敬语体)', 'ms-MY': '马来西亚马来语(非印尼语,DBP规范)' };

// 单一函数:自己持有req,硬超时(90s)时强制destroy socket并reject,防止挂起连接累积拖死event loop。
function callOpus(prompt, maxTokens) {
  const A = S.models.A;
  return new Promise((resolve, reject) => {
    const u = new URL(A.baseUrl.replace(/\/+$/, '') + '/v1/messages');
    const payload = JSON.stringify({ model: A.model, max_tokens: maxTokens || 3000, temperature: 0.2, messages: [{ role: 'user', content: prompt }] });
    let settled = false;
    const done = (err, val) => { if (settled) return; settled = true; clearTimeout(hard); try { req.destroy(); } catch {} err ? reject(err) : resolve(val); };
    const req = http.request({ hostname: u.hostname, port: u.port || 80, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': A.apiKey, 'Authorization': 'Bearer ' + A.apiKey, 'anthropic-version': '2023-06-01', 'Connection': 'close', 'Content-Length': Buffer.byteLength(payload) }, timeout: 90000 },
      res => { let d = ''; res.on('data', c => d += c); res.on('end', () => { try { const j = JSON.parse(d); done(null, (j.content && j.content[0] && j.content[0].text) || ''); } catch { done(new Error('parse')); } }); });
    req.on('error', e => done(e)); req.on('timeout', () => done(new Error('timeout')));
    const hard = setTimeout(() => done(new Error('hard-timeout-90s')), 95000); // 兜底:比socket timeout略长
    req.write(payload); req.end();
  });
}
function parseJSON(t) { let s = String(t).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim(); const a = s.indexOf('['), b = s.lastIndexOf(']'); if (a >= 0 && b > a) s = s.slice(a, b + 1); return JSON.parse(s.replace(/,\s*]/g, ']')); }
const phRe = /%\d*\$?[sd]|\{\{?\w+\}?\}|#\w+#/g;
const normPh = s => (String(s).match(phRe) || []).map(x => x.replace(/^%\d+\$([sd])$/, '%$1')).sort().join(',');
function isJson(s) { try { const v = JSON.parse(s); return v && typeof v === 'object'; } catch { return false; } }

function judgePrompt(batch) {
  return `你是资深本地化质检专家。对每条英文原文和现有译文打分,判断是否"达标可交付"(语义准确/占位符数字结构正确/符合目标语言地区习惯:繁中台湾用词无大陆腔,韩语敬语,马来语非印尼语)。
对每条返回: {"i":序号,"ok":true或false,"issue":"不达标时一句话中文错因"}。只返回JSON数组。

待评估(${batch.length}条):
${batch.map((b, i) => `[${i}] ${LANGNAME[b.lang] || b.lang}\n  英文: ${b.src}\n  译文: ${b.out}`).join('\n')}`;
}
function retransPrompt(r, refs, issue) {
  const json = isJson(r.sourceText);
  return `你是资深本地化翻译。这条译文有问题,重新翻译成${LANGNAME[r.targetLang] || r.targetLang}。
问题: ${issue}
要求:地道准确符合地区习惯;保留所有占位符(%s #xxx# {0}等)和emoji,数量名称与原文完全一致;${json ? '【JSON】只翻value,保留结构返回合法JSON;' : ''}参照其他语种理解语义但按英文翻。
只返回翻译结果,不要解释不要代码块。

英文: ${r.sourceText}
其他语种参照: ${refs}
原译文(有问题勿照抄): ${r.translation}`;
}

(async () => {
  const db = JSON.parse(fs.readFileSync(DBPATH, 'utf8'));
  const task = db.tasks.find(t => t.id === TID);
  const headers = task.headers;
  const refIdx = { th: headers.indexOf('th'), vi: headers.indexOf('vi'), ja: headers.indexOf('ja') };
  const human = db.results.filter(r => r.taskId === TID && r.route === 'human');
  const resById = new Map(db.results.filter(r => r.taskId === TID).map(r => [r.id, r]));

  let prog = { doneIds: [], judged: 0, pass: 0, retrans: 0, phReject: 0 };
  try { prog = JSON.parse(fs.readFileSync(PROG, 'utf8')); } catch {}
  const doneSet = new Set(prog.doneIds);
  const pending = human.filter(r => !doneSet.has(r.id));
  process.stderr.write(`human ${human.length},已处理 ${doneSet.size},待处理 ${pending.length}\n`);

  const BATCH = 10;
  const SAVE_EVERY = 100; // 每约100条存一次DB;配合每批心跳日志,进度随时可见
  let uncommitted = []; // 暂存:已处理但DB尚未落盘的id。只在DB存盘后才并入doneIds,防崩溃漏翻。
  let sinceSave = 0;
  function persist(tag) {
    fs.writeFileSync(DBPATH, JSON.stringify(db, null, 2));
    prog.doneIds.push(...uncommitted);  // DB已落盘,此时才认这些id为"已完成"
    uncommitted = [];
    fs.writeFileSync(PROG, JSON.stringify(prog));
    process.stderr.write(`进度 判定${prog.judged} 通过${prog.pass} 重译${prog.retrans} 驳回${prog.phReject} [${tag}]\n`);
  }
  for (let i = 0; i < pending.length; i += BATCH) {
    const batch = pending.slice(i, i + BATCH);
    const jb = batch.map(r => ({ id: r.id, lang: r.targetLang, src: String(r.sourceText || '').slice(0, 300), out: String(r.translation || '').slice(0, 300) }));
    let verdicts;
    try { verdicts = parseJSON(await callOpus(judgePrompt(jb), 2500)); }
    catch (e) { process.stderr.write(`判定批${i}失败:${e.message},跳过本批留待下轮\n`); continue; }
    process.stderr.write(`[心跳] 批 i=${i} 已判${prog.judged + jb.length} (${new Date().toLocaleTimeString()})\n`);
    for (const v of verdicts) {
      const r = batch[v.i]; if (!r) continue;
      prog.judged++;
      if (v.ok) { prog.pass++; }
      else {
        const row = task.data[r.rowIndex] || [];
        const refs = Object.entries(refIdx).filter(([k, ix]) => ix >= 0 && row[ix]).map(([k, ix]) => `${k}:${String(row[ix]).slice(0, 70)}`).join(' | ');
        try {
          let txt = (await callOpus(retransPrompt(r, refs, v.issue), 2048)).trim().replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '');
          if (normPh(r.sourceText) !== normPh(txt)) { prog.phReject++; }
          else if (isJson(r.sourceText) && !isJson(txt)) { prog.phReject++; }
          else {
            const tgt = resById.get(r.id);
            tgt.translation = txt; tgt.modelC = 'claude-opus-4-8';
            tgt.reviewReason = 'opus全量复核重译:' + String(v.issue || '').slice(0, 30);
            tgt.route = 'spot_check'; tgt.autoApprove = false;
            prog.retrans++;
          }
        } catch (e) { process.stderr.write(`重译失败 行${r.rowIndex}:${e.message}\n`); }
      }
      uncommitted.push(r.id);
      sinceSave++;
    }
    if (sinceSave >= SAVE_EVERY) { persist('已存盘'); sinceSave = 0; }
  }
  persist('完成存盘');
  console.log(`\n全量复核完成: 判定${prog.judged} | 通过${prog.pass} | opus重译${prog.retrans} | 占位符驳回${prog.phReject}`);
})();

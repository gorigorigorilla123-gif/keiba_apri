/* =========================
   パドックEV（MVP）
   - localStorage永続化
   - 単勝オッズ + パドック(加重平均) → S
   - 上位5頭 → 3連複10点（自動生成）
   - 相対EV = あなた確率 / 市場確率（単勝由来）
   - 閾値 1.05
   - 簡易ケリーで推奨金額
========================= */

const STORE_KEY = 'paddock_ev_mvp_store_v1';

const DEFAULT_CRITERIA = [
  { id: 'coat', name: '毛艶', weight: 4 },
  { id: 'calm', name: '落ち着き', weight: 4 },
  { id: 'muscle', name: '筋肉', weight: 2 }
];

// 設定（MVP固定）
const TOP_N = 5;
const REL_EV_THRESHOLD = 1.05;
// ケリー上限制御（やり過ぎ防止）
const KELLY_CAP = 0.25;     // レース予算の最大25%まで（点数ごと）
const STAKE_UNIT = 100;     // 100円単位丸め

// ---------- State ----------
let store = loadStore();
let currentRaceKey = null;

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);

const viewHome = $('view-home');
const viewRace = $('view-race');

const newDate = $('new-date');
const newTrack = $('new-track');
const newRno = $('new-rno');
const newBudget = $('new-budget');
const btnCreate = $('btn-create');
const raceList = $('race-list');

const btnBackHome = $('btn-back-home');
const raceTitle = $('race-title');
const topNLabel = $('top-n');
const weightsLabel = $('weights-label');
const raceBudgetInput = $('race-budget');

const criteriaEditor = $('criteria-editor');
const btnAddCriterion = $('btn-add-criterion');

const horseNo = $('horse-no');
const horseName = $('horse-name');
const horseOdds = $('horse-odds');
const btnAddHorse = $('btn-add-horse');
const horseTable = $('horse-table');

const btnCalc = $('btn-calc');
const btnClear = $('btn-clear');
const betsArea = $('bets-area');

const resultHit = $('result-hit');
const resultPayout = $('result-payout');
const resultStake = $('result-stake');
const btnSaveResult = $('btn-save-result');
const resultSummary = $('result-summary');

// ---------- Init ----------
initDefaults();
renderHome();
wireEvents();

function initDefaults() {
  if (!store.criteria || store.criteria.length === 0) {
    store.criteria = structuredClone(DEFAULT_CRITERIA);
    saveStore();
  }
  // date初期値
  if (!newDate.value) {
    const d = new Date();
    const iso = d.toISOString().slice(0,10);
    newDate.value = iso;
  }
}

// ---------- Events ----------
function wireEvents(){
  btnCreate.addEventListener('click', () => {
    const date = newDate.value?.trim();
    const track = newTrack.value?.trim();
    const rno = String(newRno.value || '').trim();
    const budget = Number(newBudget.value || 0);

    if (!date || !track || !rno) {
      alert('日付・競馬場・R番号を入力してください');
      return;
    }
    const key = makeRaceKey(date, track, rno);

    if (!store.races[key]) {
      store.races[key] = {
        key, date, track, rno,
        budget: budget || 1000,
        horses: [],
        // 保存用（計算結果）
        calc: null,
        // 結果
        result: { hit: 'no', payout: 0, stake: 0 }
      };
      saveStore();
    }
    openRace(key);
  });

  btnBackHome.addEventListener('click', () => {
    currentRaceKey = null;
    showHome();
    renderHome();
  });

  btnAddCriterion.addEventListener('click', () => {
    const name = prompt('評価項目名（例：発汗）');
    if (!name) return;
    const w = Number(prompt('重み（数字）', '1') || 1);
    const id = 'c_' + Math.random().toString(36).slice(2,8);
    store.criteria.push({ id, name, weight: isFinite(w) ? w : 1 });
    saveStore();
    renderCriteriaEditor();
    renderWeightsLabel();
    renderHorseTable();
  });

  btnAddHorse.addEventListener('click', () => {
    if (!currentRaceKey) return;
    const race = store.races[currentRaceKey];

    const no = Number(horseNo.value || 0);
    const name = horseName.value?.trim();
    const odds = Number(horseOdds.value || 0);

    if (!no || !name || !odds) {
      alert('馬番・馬名・単勝オッズを入力してください');
      return;
    }

    // 重複チェック（馬番）
    if (race.horses.some(h => h.no === no)) {
      alert('同じ馬番がすでにあります');
      return;
    }

    const scores = {};
    store.criteria.forEach(c => scores[c.id] = 5); // デフォルト5

    race.horses.push({
      id: 'h_' + Math.random().toString(36).slice(2,8),
      no, name, winOdds: odds,
      scores
    });

    // 入力欄クリア
    horseNo.value = '';
    horseName.value = '';
    horseOdds.value = '';

    saveStore();
    renderHorseTable();
  });

  btnCalc.addEventListener('click', () => {
    if (!currentRaceKey) return;
    const race = store.races[currentRaceKey];
    race.budget = Number(raceBudgetInput.value || race.budget || 0);
    const calc = calculateRace(race, store.criteria);
    race.calc = calc;

    // 結果入力の投資合計に自動反映（上書き可）
    resultStake.value = String(calc.totalRecommendedStake || 0);

    saveStore();
    renderBets(calc);
  });

  btnClear.addEventListener('click', () => {
    if (!currentRaceKey) return;
    const ok = confirm('このレースを削除します。よろしいですか？');
    if (!ok) return;
    delete store.races[currentRaceKey];
    saveStore();
    currentRaceKey = null;
    showHome();
    renderHome();
  });

  raceBudgetInput.addEventListener('change', () => {
    if (!currentRaceKey) return;
    const race = store.races[currentRaceKey];
    race.budget = Number(raceBudgetInput.value || race.budget || 0);
    saveStore();
  });

  btnSaveResult.addEventListener('click', () => {
    if (!currentRaceKey) return;
    const race = store.races[currentRaceKey];
    race.result = {
      hit: resultHit.value,
      payout: Number(resultPayout.value || 0),
      stake: Number(resultStake.value || 0)
    };
    saveStore();
    renderResultSummary(race);
    alert('結果を保存しました');
  });
}

// ---------- Views ----------
function showHome(){
  viewHome.classList.add('active');
  viewRace.classList.remove('active');
}

function showRace(){
  viewHome.classList.remove('active');
  viewRace.classList.add('active');
}

// ---------- Render: Home ----------
function renderHome(){
  showHome();
  const keys = Object.keys(store.races).sort().reverse();
  raceList.innerHTML = '';

  if (keys.length === 0) {
    raceList.innerHTML = `<div class="hint">まだレースがありません。</div>`;
    return;
  }

  keys.forEach(key => {
    const r = store.races[key];
    const stake = r.result?.stake || 0;
    const payout = r.result?.payout || 0;
    const roi = stake > 0 ? (payout / stake) : null;

    const div = document.createElement('div');
    div.className = 'race-item';
    div.style.padding = '10px';
    div.style.border = '1px solid var(--line)';
    div.style.borderRadius = '12px';
    div.style.marginBottom = '8px';
    div.style.background = '#0b1020';

    div.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
        <div>
          <div style="font-weight:800">${escapeHtml(r.date)} / ${escapeHtml(r.track)} / ${escapeHtml(r.rno)}R</div>
          <div class="hint">馬 ${r.horses.length}頭 / 予算 ${r.budget || 0}円</div>
        </div>
        <div style="text-align:right">
          <div class="hint">回収率</div>
          <div style="font-weight:800">${roi === null ? '-' : (roi*100).toFixed(1) + '%'}</div>
        </div>
      </div>
      <div style="margin-top:8px;display:flex;gap:8px;justify-content:flex-end;">
        <button class="secondary" data-open="${escapeHtml(key)}">開く</button>
      </div>
    `;
    div.querySelector('[data-open]').addEventListener('click', () => openRace(key));
    raceList.appendChild(div);
  });
}

// ---------- Open Race ----------
function openRace(key){
  currentRaceKey = key;
  const race = store.races[key];
  if (!race) return;

  showRace();
  raceTitle.textContent = `${race.date} / ${race.track} / ${race.rno}R`;
  topNLabel.textContent = String(TOP_N);
  raceBudgetInput.value = String(race.budget || 1000);

  renderWeightsLabel();
  renderCriteriaEditor();
  renderHorseTable();

  // 既存計算あれば表示
  if (race.calc) renderBets(race.calc);
  else betsArea.innerHTML = `<div class="hint">「買い目を計算」を押すと表示されます。</div>`;

  // 結果表示
  resultHit.value = race.result?.hit || 'no';
  resultPayout.value = String(race.result?.payout || 0);
  resultStake.value = String(race.result?.stake || 0);
  renderResultSummary(race);
}

// ---------- Criteria Editor ----------
function renderWeightsLabel(){
  const parts = store.criteria.map(c => `${c.name}${c.weight}`);
  weightsLabel.textContent = parts.join(' / ');
}

function renderCriteriaEditor(){
  criteriaEditor.innerHTML = '';
  store.criteria.forEach((c, idx) => {
    const wrap = document.createElement('div');
    wrap.className = 'row';
    wrap.innerHTML = `
      <label>項目</label>
      <input data-cname value="${escapeAttr(c.name)}" />
      <label style="width:70px">重み</label>
      <input data-cw type="number" step="1" value="${escapeAttr(String(c.weight))}" style="max-width:120px" />
      <button class="danger" data-del>削除</button>
    `;

    const inpName = wrap.querySelector('[data-cname]');
    const inpW = wrap.querySelector('[data-cw]');
    const btnDel = wrap.querySelector('[data-del]');

    inpName.addEventListener('change', () => {
      c.name = inpName.value.trim() || c.name;
      saveStore();
      renderWeightsLabel();
      renderHorseTable();
    });
    inpW.addEventListener('change', () => {
      const w = Number(inpW.value || 0);
      c.weight = isFinite(w) ? w : c.weight;
      saveStore();
      renderWeightsLabel();
    });
    btnDel.addEventListener('click', () => {
      const ok = confirm('この評価項目を削除します（各馬のこの項目スコアも消えます）。よろしいですか？');
      if (!ok) return;
      store.criteria.splice(idx, 1);

      // 全レース全馬から該当スコア削除
      Object.values(store.races).forEach(r => {
        r.horses.forEach(h => { delete h.scores[c.id]; });
      });

      saveStore();
      renderWeightsLabel();
      renderCriteriaEditor();
      renderHorseTable();
    });

    criteriaEditor.appendChild(wrap);
  });
}

// ---------- Horses ----------
function renderHorseTable(){
  if (!currentRaceKey) return;
  const race = store.races[currentRaceKey];

  if (race.horses.length === 0) {
    horseTable.innerHTML = `<div class="hint">まだ馬がいません。上の入力から追加してください。</div>`;
    return;
  }

  const thCriteria = store.criteria.map(c => `<th>${escapeHtml(c.name)}<div class="hint">0-10</div></th>`).join('');

  const rows = race.horses
    .sort((a,b)=>a.no-b.no)
    .map(h => {
      const tds = store.criteria.map(c => {
        if (h.scores[c.id] === undefined) h.scores[c.id] = 5;
        return `
          <td>
            <input data-score="${h.id}:${c.id}" type="number" min="0" max="10" step="1"
              value="${escapeAttr(String(h.scores[c.id]))}" />
          </td>`;
      }).join('');

      return `
        <tr>
          <td>${h.no}</td>
          <td>${escapeHtml(h.name)}</td>
          <td>
            <input data-odds="${h.id}" type="number" min="1.0" step="0.1"
              value="${escapeAttr(String(h.winOdds))}" />
          </td>
          ${tds}
          <td><button class="danger" data-delhorse="${h.id}">削除</button></td>
        </tr>`;
    }).join('');

  horseTable.innerHTML = `
    <table class="table">
      <thead>
        <tr>
          <th>馬番</th>
          <th>馬名</th>
          <th>単勝</th>
          ${thCriteria}
          <th></th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="hint mt8">評価はデフォルト5。現地で見て0〜10で調整。</div>
  `;

  // score change
  horseTable.querySelectorAll('[data-score]').forEach(inp => {
    inp.addEventListener('change', () => {
      const [hid, cid] = inp.dataset.score.split(':');
      const v = clamp(Number(inp.value), 0, 10);
      const h = race.horses.find(x => x.id === hid);
      if (!h) return;
      h.scores[cid] = v;
      saveStore();
    });
  });

  // odds change
  horseTable.querySelectorAll('[data-odds]').forEach(inp => {
    inp.addEventListener('change', () => {
      const hid = inp.dataset.odds;
      const v = Number(inp.value || 0);
      const h = race.horses.find(x => x.id === hid);
      if (!h) return;
      h.winOdds = v;
      saveStore();
    });
  });

  // delete horse
  horseTable.querySelectorAll('[data-delhorse]').forEach(btn => {
    btn.addEventListener('click', () => {
      const hid = btn.dataset.delhorse;
      const ok = confirm('この馬を削除します。よろしいですか？');
      if (!ok) return;
      race.horses = race.horses.filter(h => h.id !== hid);
      saveStore();
      renderHorseTable();
    });
  });
}

// ---------- Calculation Core ----------
function calculateRace(race, criteria){
  // 1) 市場確率（単勝から）: p_mkt_raw = 1/odds
  const horses = race.horses.map(h => ({
    ...h,
    pMktRaw: h.winOdds > 0 ? (1 / h.winOdds) : 0,
    paddockAvg: weightedAvg(h.scores, criteria),
  }));

  // 2) パドック補正（0..10 → 0.6..1.4 にマップ）
  //    5がニュートラル
  horses.forEach(h => {
    const m = mapScoreToMultiplier(h.paddockAvg);
    h.paddockMul = m;
    h.pAdjRaw = h.pMktRaw * m;
  });

  // 3) “S”ランキング用（レース内で按分＝合計1）
  const sumAdj = horses.reduce((s,h)=>s+h.pAdjRaw,0) || 1;
  const sumMkt = horses.reduce((s,h)=>s+h.pMktRaw,0) || 1;

  horses.forEach(h => {
    h.pAdj = h.pAdjRaw / sumAdj;
    h.pMkt = h.pMktRaw / sumMkt;
    h.S = h.pAdj; // MVPではS=按分確率
  });

  // 4) 上位N（S降順）
  const ranked = [...horses].sort((a,b)=>b.S-a.S);
  const top = ranked.slice(0, TOP_N);

  // 5) 3連複10点（上位5頭の組み合わせ）
  const combos = comb3(top);

  // 6) 組み合わせの “あなた”確率と “市場”確率（どちらも候補内で正規化）
  const youRaw = combos.map(c => ({
    ...c,
    youRaw: c.a.pAdj * c.b.pAdj * c.c.pAdj,
    mktRaw: c.a.pMkt * c.b.pMkt * c.c.pMkt
  }));

  const youSum = youRaw.reduce((s,x)=>s+x.youRaw,0) || 1;
  const mktSum = youRaw.reduce((s,x)=>s+x.mktRaw,0) || 1;

  const scored = youRaw.map(x => {
    const pYou = x.youRaw / youSum;
    const pMkt = x.mktRaw / mktSum;

    const relEV = pMkt > 0 ? (pYou / pMkt) : 0;

    // 簡易ケリー（候補内の“公正オッズ”を 1/pMkt として扱う）
    const fairOdds = pMkt > 0 ? (1 / pMkt) : 0;
    const b = Math.max(fairOdds - 1, 0); // 利得倍率
    const p = pYou;
    const q = 1 - p;
    let f = 0;
    if (b > 0) f = (b*p - q) / b;
    f = clamp(f, 0, KELLY_CAP);

    const recommended = roundTo(race.budget * f, STAKE_UNIT);

    return {
      ...x,
      pYou, pMkt, relEV,
      kellyFraction: f,
      recommended
    };
  }).sort((a,b)=>b.relEV-a.relEV);

  // 7) 合計推奨
  const totalRecommendedStake = scored.reduce((s,x)=>s+x.recommended,0);

  return {
    ranked,
    top,
    combos: scored,
    totalRecommendedStake
  };
}

// ---------- Render Bets ----------
function renderBets(calc){
  if (!calc || !calc.combos) {
    betsArea.innerHTML = `<div class="hint">計算結果がありません。</div>`;
    return;
  }

  const topHtml = calc.top.map((h, i) => {
    return `
      <tr>
        <td>${i+1}</td>
        <td>${h.no}</td>
        <td>${escapeHtml(h.name)}</td>
        <td>${h.winOdds.toFixed(1)}</td>
        <td>${h.paddockAvg.toFixed(1)}</td>
        <td>${h.paddockMul.toFixed(2)}</td>
        <td>${(h.S*100).toFixed(1)}%</td>
      </tr>
    `;
  }).join('');

  const comboRows = calc.combos.map((x, idx) => {
    const badge = x.relEV >= REL_EV_THRESHOLD ? 'ok' : (x.relEV >= 1.0 ? 'warn' : 'bad');
    const badgeText = x.relEV >= REL_EV_THRESHOLD ? '買い候補' : (x.relEV >= 1.0 ? '様子見' : '見送り');

    const pick = `${x.a.no}-${x.b.no}-${x.c.no}`;
    const names = `${escapeHtml(x.a.name)} / ${escapeHtml(x.b.name)} / ${escapeHtml(x.c.name)}`;

    return `
      <tr>
        <td>${idx+1}</td>
        <td><b>${pick}</b><div class="hint">${names}</div></td>
        <td>${(x.pYou*100).toFixed(1)}%</td>
        <td>${(x.pMkt*100).toFixed(1)}%</td>
        <td><span class="badge ${badge}">${badgeText}</span><div class="hint">相対EV ${x.relEV.toFixed(2)}</div></td>
        <td>${x.recommended.toLocaleString()}円<div class="hint">f=${x.kellyFraction.toFixed(3)}</div></td>
      </tr>
    `;
  }).join('');

  betsArea.innerHTML = `
    <details open>
      <summary>上位${TOP_N}頭（S順）</summary>
      <table class="table mt8">
        <thead>
          <tr>
            <th>#</th><th>馬番</th><th>馬名</th><th>単勝</th><th>パドック平均</th><th>補正</th><th>S</th>
          </tr>
        </thead>
        <tbody>${topHtml}</tbody>
      </table>
    </details>

    <div class="divider"></div>

    <div class="mini">
      <div class="k">推奨投資合計（目安）</div>
      <div class="v">${(calc.totalRecommendedStake || 0).toLocaleString()}円</div>
      <div class="hint">結果入力の「投資合計」に自動反映。必要なら上書きOK。</div>
    </div>

    <table class="table mt12">
      <thead>
        <tr>
          <th>#</th><th>買い目</th><th>あなた確率</th><th>市場確率</th><th>判定</th><th>推奨金額</th>
        </tr>
      </thead>
      <tbody>${comboRows}</tbody>
    </table>
  `;
}

// ---------- Result Summary ----------
function renderResultSummary(race){
  const stake = race.result?.stake || 0;
  const payout = race.result?.payout || 0;
  const roi = stake > 0 ? payout / stake : null;
  const profit = payout - stake;

  resultSummary.innerHTML = `
    <div class="mini">
      <div class="k">回収率</div>
      <div class="v">${roi === null ? '-' : (roi*100).toFixed(1) + '%'}</div>
      <div class="hint">損益：${profit.toLocaleString()}円</div>
    </div>
  `;
}

// ---------- Helpers ----------
function weightedAvg(scoresById, criteria){
  let wsum = 0;
  let ssum = 0;
  criteria.forEach(c => {
    const v = Number(scoresById[c.id] ?? 5);
    const w = Number(c.weight ?? 1);
    ssum += v * w;
    wsum += w;
  });
  if (wsum <= 0) return 5;
  return ssum / wsum;
}

// 0..10 -> 0.60..1.40（中心5で1.0）
function mapScoreToMultiplier(avg){
  // avg=5 -> 1.0
  // 0 -> 0.60, 10 -> 1.40
  const t = clamp(avg, 0, 10) / 10; // 0..1
  return 0.60 + 0.80 * t;
}

function comb3(list){
  const out = [];
  for (let i=0;i<list.length;i++){
    for (let j=i+1;j<list.length;j++){
      for (let k=j+1;k<list.length;k++){
        out.push({ a:list[i], b:list[j], c:list[k] });
      }
    }
  }
  return out;
}

function makeRaceKey(date, track, rno){
  return `${date}_${track}_${rno}`;
}

function clamp(x, a, b){
  if (!isFinite(x)) return a;
  return Math.min(Math.max(x, a), b);
}

function roundTo(x, unit){
  if (!isFinite(x)) return 0;
  return Math.round(x / unit) * unit;
}

function escapeHtml(s){
  return String(s)
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;')
    .replaceAll('>','&gt;')
    .replaceAll('"','&quot;')
    .replaceAll("'",'&#039;');
}
function escapeAttr(s){ return escapeHtml(s); }

// ---------- Storage ----------
function loadStore(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { criteria: [], races: {} };
    const obj = JSON.parse(raw);
    // 安全策
    obj.criteria = obj.criteria || [];
    obj.races = obj.races || {};
    return obj;
  }catch(e){
    return { criteria: [], races: {} };
  }
}
function saveStore(){
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}
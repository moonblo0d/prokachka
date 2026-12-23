{
const TR = window.TRACKS, ST = window.STAGES;
const ALL = TR.flatMap(t => t.lessons.map(l => ({ ...l, tr: t })));
const BY = Object.fromEntries(ALL.map(l => [l.id, l]));
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dstr = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => dstr(new Date());
const LKEY = 'prokachka-progress-v1';
const blank = () => ({ done: {}, quiz: {}, code: {}, tasks: {}, notes: {}, days: {}, started: Date.now() });

let prog = blank();
try { const s = JSON.parse(localStorage.getItem(LKEY) || 'null'); if (s) prog = { ...blank(), ...s }; } catch (e) {}
const CFG = window.APP_CONFIG || {};
const sb = (CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase) ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY) : null;
let me = null, myName = '', mode = sb ? 'wait' : 'local', isOwner = false, authReady = !sb;
let mentorMsg = null, students = [];
let saveTimer = null, saving = Promise.resolve();

// ---------- progress maths ----------
function xpOf(p) {
  let x = Object.keys(p.done || {}).length * 20 + Object.keys(p.code || {}).length * 15;
  for (const v of Object.values(p.quiz || {})) x += (v[0] || 0) * 5;
  for (const v of Object.values(p.tasks || {})) x += (v || []).filter(Boolean).length * 2;
  return x;
}
function streakOf(p) {
  const d = new Date(); let n = 0;
  if (!(p.days || {})[dstr(d)]) d.setDate(d.getDate() - 1);
  while ((p.days || {})[dstr(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const doneIn = (p, t) => t.lessons.filter(l => (p.done || {})[l.id]).length;
const totalDone = p => ALL.filter(l => (p.done || {})[l.id]).length;
function nextLesson(p) {
  for (const s of [1, 2, 3]) for (const l of ALL) if (l.s === s && !(p.done || {})[l.id]) return l;
  return null;
}
function lastActive(p) { const k = Object.keys(p.days || {}).sort(); return k[k.length - 1] || '—'; }

// ---------- saving ----------
function persistLocal() { try { localStorage.setItem(LKEY, JSON.stringify(prog)); } catch (e) {} }
function save(patch) {
  // patch: {field: {key: value}} — merged into prog and into the db document
  const t = today();
  patch.days = { [t]: ((prog.days || {})[t] || 0) + 1 };
  patch.updatedAt = Date.now();
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) prog[k] = { ...(prog[k] || {}), ...v };
    else prog[k] = v;
  }
  persistLocal();
  if (mode === 'db') { clearTimeout(saveTimer); setSync('сохраняю…'); saveTimer = setTimeout(pushRemote, 700); }
  else setSync();
}
function pushRemote() {
  const row = { user_id: me, name: myName, data: prog, updated_at: new Date().toISOString() };
  saving = saving.then(async () => {
    const { error } = await sb.from('progress').upsert(row);
    setSync(error ? 'ошибка сохранения — проверь интернет' : undefined);
  });
}
function setSync(txt) {
  const el = $('sync');
  el.textContent = txt || (mode === 'db' ? 'синхронизировано ✓' : mode === 'wait' ? 'подключаюсь…' : 'только этот браузер');
}

// ---------- routing & render ----------
function nav() {
  const h = location.hash.slice(1) || 'home';
  const items = [['home', 'Главная'], ...TR.map(t => ['t-' + t.id, t.t])];
  if (isOwner) items.push(['mentor', 'Наставник']);
  $('nav').innerHTML = items.map(([id, n]) => {
    const on = h === id || (h.startsWith('l-') && BY[h.slice(2)] && 't-' + BY[h.slice(2)].tr.id === id);
    return `<a href="#${id}" class="${on ? 'on' : ''}">${esc(n)}</a>`;
  }).join('');
}
function render() {
  nav();
  const h = location.hash.slice(1) || 'home';
  const app = $('app');
  if (!authReady) { app.innerHTML = '<div class="wrap"><section><p>Подключаюсь…</p></section></div>'; return; }
  if (sb && !me) { app.innerHTML = loginView(); bindLogin(); return; }
  if (h.startsWith('t-') && TR.find(t => t.id === h.slice(2))) app.innerHTML = trackView(TR.find(t => t.id === h.slice(2)));
  else if (h.startsWith('l-') && BY[h.slice(2)]) { app.innerHTML = lessonView(BY[h.slice(2)]); bindLesson(BY[h.slice(2)]); }
  else if (h === 'mentor' && isOwner) { app.innerHTML = mentorView(); bindMentor(); }
  else { app.innerHTML = homeView(); bindHome(); }
}
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });

function heat(p) {
  const cells = [], d = new Date(); d.setDate(d.getDate() - 7 * 16 + 1);
  while (d.getDay() !== 1) d.setDate(d.getDate() - 1);
  const end = new Date();
  for (; d <= end; d.setDate(d.getDate() + 1)) {
    const n = (p.days || {})[dstr(d)] || 0;
    cells.push(`<i class="${n ? (n > 8 ? 'l3' : n > 3 ? 'l2' : 'l1') : ''}" title="${dstr(d)}: ${n}"></i>`);
  }
  return `<div class="heat" aria-label="Активность за 16 недель">${cells.join('')}</div>`;
}
function banner() {
  if (mode === 'db' || mode === 'wait') return '';
  return `<div class="banner">Нет связи с сервером: прогресс пока сохраняется только в этом браузере. Когда интернет вернётся, обнови страницу — всё досинхронизируется. Можно также отправить отчёт кнопкой «Скопировать отчёт» ниже.</div>`;
}

function homeView() {
  const total = ALL.length, done = totalDone(prog), nx = nextLesson(prog);
  const msg = mentorMsg && mentorMsg.msg ? `<div class="msg"><small>Сообщение от наставника · ${esc(new Date(mentorMsg.at || 0).toLocaleDateString('ru-RU'))}</small><div id="mmsg"></div></div>` : '';
  return `<div class="hero"><div class="wrap">
  <div>
    <h1>Два года, семь навыков, один урок за раз</h1>
    <p>Проходи уроки по порядку этапов: теория, практика руками, короткий тест. Каждый день хоть немного — и серия растёт.</p>
    ${banner()}
    <div class="btns">${nx ? `<a href="#l-${nx.id}"><button class="pri">Продолжить: ${esc(nx.tr.t)} — ${esc(nx.t)}</button></a>` : '<button class="pri" disabled>Все уроки пройдены 🎉</button>'}</div>
    ${msg}
  </div>
  <div>
    <div class="big">${pct(done, total)}%</div>
    <div class="note">пройдено ${done} из ${total} уроков</div>
    <div class="bar" style="margin-top:10px"><i style="width:${pct(done, total)}%"></i></div>
    <div class="stats">
      <div class="stat"><b>${streakOf(prog)}</b><span>дней подряд</span></div>
      <div class="stat"><b>${xpOf(prog)}</b><span>опыт (XP)</span></div>
      <div class="stat"><b>${Object.keys(prog.days || {}).length}</b><span>дней занятий</span></div>
    </div>
    <div class="note">Активность за 16 недель</div>
    ${heat(prog)}
  </div>
</div></div>
<div class="wrap">
  <div class="tracks">${TR.map(t => { const d = doneIn(prog, t), n = t.lessons.length; return `<a class="tcard" href="#t-${t.id}" style="--c:${t.color}">
    <h3>${esc(t.t)}</h3><p>${esc(t.d)}</p><div class="row"><span>${d} / ${n} уроков</span><span>${pct(d, n)}%</span></div>
    <div class="bar"><i style="width:${pct(d, n)}%;background:${t.color}"></i></div></a>`; }).join('')}</div>
  <section style="padding-top:0"><h2>Дорожная карта</h2>
  <div class="road">${ST.map(s => { const ls = ALL.filter(l => l.s === s.n), d = ls.filter(l => prog.done[l.id]).length; return `<div><b>${esc(s.t)}</b><div class="note">${esc(s.p)} · ${d}/${ls.length}</div><div class="bar" style="margin-top:8px"><i style="width:${pct(d, ls.length)}%"></i></div></div>`; }).join('')}</div>
  <p class="note">Этапы — ориентир, а не дедлайн. Неделя для примера: Пн/Ср/Пт — программирование, Вт/Чт — математика или физика, каждый день 15 минут английского, Сб — Linux/Windows.</p>
  <div class="btns"><button id="copyrep">Скопировать отчёт</button><span class="note" id="copyok" role="status"></span></div>
  </section>
</div>`;
}
function bindHome() {
  const m = $('mmsg'); if (m) m.textContent = mentorMsg.msg;
  $('copyrep').onclick = async () => {
    const lines = [`Прогресс: ${totalDone(prog)}/${ALL.length} уроков, серия ${streakOf(prog)} дн., XP ${xpOf(prog)}`,
      ...TR.map(t => `${t.t}: ${doneIn(prog, t)}/${t.lessons.length}`),
      'Последние: ' + Object.entries(prog.done).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => BY[id] ? BY[id].t : id).join(', ')];
    try { await navigator.clipboard.writeText(lines.join('\n')); $('copyok').textContent = 'Скопировано — отправь Илье'; }
    catch (e) { $('copyok').textContent = 'Не удалось скопировать: ' + lines.join(' · '); }
  };
}

function trackView(t) {
  const d = doneIn(prog, t);
  return `<div class="hero"><div class="wrap" style="grid-template-columns:minmax(0,1fr)">
  <div><h1 style="color:${t.color}">${esc(t.t)}</h1><p>${esc(t.d)}</p>
  <div class="note">${d} из ${t.lessons.length} уроков</div><div class="bar" style="margin-top:8px;max-width:520px"><i style="width:${pct(d, t.lessons.length)}%;background:${t.color}"></i></div></div></div></div>
  <div class="wrap"><section>${ST.map(s => { const ls = t.lessons.filter(l => l.s === s.n); if (!ls.length) return '';
    return `<div class="stage"><h3>${esc(s.t)}</h3><span>${esc(s.p)}</span></div>` + ls.map(l => {
      const qz = prog.quiz[l.id], dn = prog.done[l.id];
      return `<a class="lrow" href="#l-${l.id}"><span class="dot ${dn ? 'done' : ''}">${dn ? '✓' : ''}</span><span><b>${esc(l.t)}</b>${l.c ? ' <span class="note">· задача на Python</span>' : ''}</span>
      <span class="meta">${qz ? `тест ${qz[0]}/${qz[1]} · ` : ''}~${l.m} мин</span></a>`; }).join(''); }).join('')}</section></div>`;
}

function lessonView(l) {
  const t = l.tr, i = t.lessons.findIndex(x => x.id === l.id), prev = t.lessons[i - 1], next = t.lessons[i + 1];
  const tk = prog.tasks[l.id] || [], dn = prog.done[l.id], qz = prog.quiz[l.id];
  return `<div class="wrap"><div class="lesson">
  <div>
    <p class="note"><a href="#t-${t.id}">${esc(t.t)}</a> · урок ${i + 1} из ${t.lessons.length} · ${esc(ST[l.s - 1].t)} · ~${l.m} мин</p>
    <h1>${esc(l.t)}</h1>
    <div class="body">${l.b}</div>
    ${l.c ? `<div class="box" id="sandbox"><h3>Песочница Python ${prog.code[l.id] ? '<span class="res ok">· решено ✓</span>' : ''}</h3>
      <p>${esc(l.c.task)}</p>
      <textarea class="ed" id="code" spellcheck="false" aria-label="Код на Python">${esc((prog.notes['code:' + l.id]) || l.c.starter)}</textarea>
      <label class="note" for="stdin">Входные данные (то, что прочитает input())</label>
      <textarea id="stdin" rows="2" spellcheck="false">${esc(l.c.stdin)}</textarea>
      <div class="btns"><button class="pri" id="run">Запустить и проверить</button><button id="reset">Сбросить код</button></div>
      <pre class="out" id="out" aria-live="polite">Вывод появится здесь. Первый запуск загружает Python (~10 МБ), подожди немного.</pre>
      <div class="res" id="verdict"></div>
      <p class="note">Ожидаемый вывод для этих входных данных: <code>${esc(l.c.expect).replace(/\n/g, ' ⏎ ')}</code>. Если программа зависла (бесконечный цикл) — перезагрузи страницу.</p>
    </div>` : ''}
    <div class="box"><h3>Тест</h3><div id="quiz">${l.q.map((q, qi) => `<div class="q"><p>${qi + 1}. ${q[0]}</p>${q[1].map((o, oi) => `<button class="opt" data-q="${qi}" data-o="${oi}">${o}</button>`).join('')}</div>`).join('')}</div>
      <div class="res" id="qres">${qz ? `Лучший результат: ${qz[0]} из ${qz[1]}` : ''}</div></div>
    <div class="pager">${prev ? `<a href="#l-${prev.id}"><button>← ${esc(prev.t)}</button></a>` : '<span></span>'}${next ? `<a href="#l-${next.id}"><button>${esc(next.t)} →</button></a>` : `<a href="#t-${t.id}"><button>К списку уроков</button></a>`}</div>
  </div>
  <aside>
    <div class="box"><h3>Практика</h3>${l.x.map((x, xi) => `<label class="task"><input type="checkbox" data-t="${xi}" ${tk[xi] ? 'checked' : ''}><span>${esc(x)}</span></label>`).join('')}</div>
    <div class="box"><h3>Материалы</h3><ul>${l.r.map(r => `<li><a href="${r[1]}" target="_blank" rel="noopener">${esc(r[0])}</a></li>`).join('')}</ul></div>
    <div class="box"><h3>Заметки</h3><textarea id="note" rows="5" placeholder="Что поняла, что было сложно, ссылки на свои решения…">${esc(prog.notes[l.id] || '')}</textarea>
      <div class="note" id="nsaved" role="status">Наставник видит заметки.</div></div>
    <div class="box"><button class="pri" id="donebtn" style="width:100%">${dn ? 'Урок пройден ✓ (снять отметку)' : 'Отметить урок пройденным'}</button>
      <p class="note">Советуем отмечать после практики и теста хотя бы на 2 из 3.</p></div>
  </aside>
</div></div>`;
}

let pyP = null;
function loadPy(out) {
  if (pyP) return pyP;
  pyP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js';
    s.onload = () => window.loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/' }).then(res, rej);
    s.onerror = () => rej(new Error('не удалось загрузить Python'));
    document.body.appendChild(s);
  });
  pyP.catch(() => { pyP = null; });
  return pyP;
}
const norm = s => String(s).replace(/\r/g, '').split('\n').map(x => x.replace(/\s+$/, '')).join('\n').trim();

function bindLesson(l) {
  // tasks
  document.querySelectorAll('[data-t]').forEach(cb => cb.onchange = () => {
    const arr = l.x.map((_, i) => !!(prog.tasks[l.id] || [])[i]); arr[+cb.dataset.t] = cb.checked;
    save({ tasks: { [l.id]: arr } });
  });
  // notes
  let nt; $('note').oninput = e => { clearTimeout(nt); $('nsaved').textContent = 'Сохраняю…'; nt = setTimeout(() => { save({ notes: { [l.id]: e.target.value } }); $('nsaved').textContent = 'Сохранено. Наставник видит заметки.'; }, 900); };
  // done
  $('donebtn').onclick = () => {
    if (prog.done[l.id]) { const d = { ...prog.done }; delete d[l.id]; prog.done = d; save({ done: { [l.id]: null } }); }
    else save({ done: { [l.id]: Date.now() } });
    render();
  };
  // quiz
  const ans = {};
  document.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    const qi = +b.dataset.q, oi = +b.dataset.o; if (qi in ans) return;
    ans[qi] = oi === l.q[qi][2];
    b.classList.add(ans[qi] ? 'right' : 'wrong');
    if (!ans[qi]) document.querySelector(`.opt[data-q="${qi}"][data-o="${l.q[qi][2]}"]`).classList.add('right');
    if (Object.keys(ans).length === l.q.length) {
      const sc = Object.values(ans).filter(Boolean).length, best = prog.quiz[l.id];
      $('qres').textContent = `Результат: ${sc} из ${l.q.length}` + (sc === l.q.length ? ' — отлично!' : sc >= 2 ? ' — хорошо' : ' — перечитай теорию и попробуй ещё раз (обнови урок)');
      $('qres').className = 'res ' + (sc >= 2 ? 'ok' : 'no');
      if (!best || sc > best[0]) save({ quiz: { [l.id]: [sc, l.q.length] } });
      else save({});
    }
  });
  // sandbox
  if (l.c) {
    const ed = $('code');
    ed.onkeydown = e => { if (e.key === 'Tab') { e.preventDefault(); const s = ed.selectionStart; ed.setRangeText('    ', s, ed.selectionEnd, 'end'); } };
    let ct; ed.oninput = () => { clearTimeout(ct); ct = setTimeout(() => { prog.notes['code:' + l.id] = ed.value; persistLocal(); }, 600); };
    $('reset').onclick = () => { ed.value = l.c.starter; };
    $('run').onclick = async () => {
      const out = $('out'), v = $('verdict'), btn = $('run');
      btn.disabled = true; v.textContent = ''; out.textContent = pyP ? 'Выполняю…' : 'Загружаю Python… (один раз, ~10 МБ)';
      try {
        const py = await loadPy();
        out.textContent = 'Выполняю…';
        await new Promise(r => setTimeout(r, 30));
        const g = py.globals.get('dict')();
        g.set('__inp', $('stdin').value.replace(/\r/g, '') + '\n');
        py.runPython('import sys, io\n__name__ = "__main__"\nsys.stdin = io.StringIO(__inp)\nsys.stdout = io.StringIO()\nsys.stderr = sys.stdout', { globals: g });
        let err = '';
        try { py.runPython(ed.value, { globals: g }); }
        catch (e) { const m = String(e.message || e).trim().split('\n'); err = m[m.length - 1]; }
        const text = py.runPython('sys.stdout.getvalue()', { globals: g });
        py.runPython('sys.stdout = sys.__stdout__\nsys.stderr = sys.__stderr__\nsys.stdin = sys.__stdin__', { globals: g });
        g.destroy();
        out.textContent = (text || '') + (err ? (text ? '\n' : '') + 'Ошибка: ' + err : '') || '(программа ничего не вывела)';
        const okIn = norm($('stdin').value) === norm(l.c.stdin);
        if (err) { v.textContent = 'Есть ошибка — прочитай последнюю строку сообщения, там обычно подсказка.'; v.className = 'res no'; }
        else if (!okIn) { v.textContent = 'Входные данные изменены — автопроверка работает только на исходных. Верни их, чтобы засчитать.'; v.className = 'res'; }
        else if (norm(text) === norm(l.c.expect)) {
          v.textContent = 'Верно! Задача засчитана ✓'; v.className = 'res ok';
          prog.notes['code:' + l.id] = ed.value;
          if (!prog.code[l.id]) save({ code: { [l.id]: Date.now() }, notes: { ['code:' + l.id]: ed.value } });
        } else { v.textContent = 'Пока не совпадает с ожидаемым выводом. Сравни построчно.'; v.className = 'res no'; }
      } catch (e) { out.textContent = 'Не получилось запустить Python: ' + (e.message || e) + '. Проверь интернет и попробуй ещё раз.'; }
      btn.disabled = false;
    };
  }
}

// ---------- mentor ----------
function mentorView() {
  const list = students.length ? students.map(s => {
    const p = { ...blank(), ...s.data }, tot = totalDone(p);
    const recent = Object.entries(p.done || {}).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const notes = Object.entries(p.notes || {}).filter(([k, v]) => !k.startsWith('code:') && v && BY[k]);
    const quizzes = Object.entries(p.quiz || {});
    const qs = quizzes.reduce((a, [, v]) => [a[0] + v[0], a[1] + v[1]], [0, 0]);
    return `<div class="stu" data-id="${esc(s.id)}">
      <h2>${esc(s.name || 'Ученик')}${s.id === me ? ' <span class="note">(это ты)</span>' : ''}</h2>
      <div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">
        <div class="stat"><b>${pct(tot, ALL.length)}%</b><span>${tot} из ${ALL.length} уроков</span></div>
        <div class="stat"><b>${streakOf(p)}</b><span>дней подряд</span></div>
        <div class="stat"><b>${xpOf(p)}</b><span>XP</span></div>
        <div class="stat"><b>${esc(lastActive(p))}</b><span>последний день занятий</span></div>
        <div class="stat"><b>${qs[1] ? pct(qs[0], qs[1]) + '%' : '—'}</b><span>верных в тестах</span></div>
        <div class="stat"><b>${Object.keys(p.code || {}).length}</b><span>задач на Python</span></div>
      </div>
      <div class="minis">${TR.map(t => { const d = doneIn(p, t); return `<div>${esc(t.t)} · ${d}/${t.lessons.length}<div class="bar"><i style="width:${pct(d, t.lessons.length)}%;background:${t.color}"></i></div></div>`; }).join('')}</div>
      ${heat(p)}
      <details open><summary>Последние пройденные уроки</summary><ol class="log">${recent.map(([id, ts]) => `<li>${esc(BY[id] ? BY[id].tr.t + ' — ' + BY[id].t : id)} <span class="note">${esc(new Date(ts).toLocaleDateString('ru-RU'))}${p.quiz[id] ? ' · тест ' + p.quiz[id][0] + '/' + p.quiz[id][1] : ''}</span></li>`).join('') || '<li class="note">Пока нет</li>'}</ol></details>
      <details><summary>Заметки (${notes.length})</summary>${notes.map(([id, v]) => `<div class="msg"><small>${esc(BY[id].t)}</small><div style="white-space:pre-wrap">${esc(v)}</div></div>`).join('') || '<p class="note">Пока нет заметок</p>'}</details>
      <div style="margin-top:14px"><label for="m-${esc(s.id)}"><b>Сообщение на главную ученика</b></label>
        <textarea id="m-${esc(s.id)}" rows="3" placeholder="Например: на этой неделе — циклы в Python и 3 видео по английскому. Молодец!"></textarea>
        <div class="btns"><button class="pri" data-send="${esc(s.id)}">Отправить</button><span class="note" data-st="${esc(s.id)}" role="status"></span></div></div>
    </div>`;
  }).join('') : '<p>Пока никто не начал. Отправь ученице ссылку на сайт — её прогресс появится здесь после регистрации.</p>';
  return `<div class="wrap"><section><h1>Наставник</h1><p class="note">Видно только наставнику. Данные обновляются автоматически раз в минуту и при возврате на вкладку.</p>
  <div class="btns" style="margin-bottom:16px"><button id="mrefresh">Обновить сейчас</button></div>${list}</section></div>`;
}
function bindMentor() {
  $('mrefresh').onclick = loadStudents;
  document.querySelectorAll('[data-send]').forEach(b => b.onclick = async () => {
    const id = b.dataset.send, ta = $('m-' + id), st = document.querySelector(`[data-st="${CSS.escape(id)}"]`);
    b.disabled = true;
    const { error } = await sb.from('messages').upsert({ user_id: id, msg: ta.value.trim(), at: new Date().toISOString() });
    st.textContent = error ? 'Не удалось отправить' : 'Отправлено ✓';
    b.disabled = false;
  });
}

// ---------- login ----------
function loginView() {
  return `<div class="hero"><div class="wrap" style="grid-template-columns:minmax(0,1fr)"><div style="max-width:460px">
  <h1>Вход</h1><p>Чтобы прогресс сохранялся на всех устройствах и его видел наставник.</p>
  <form id="lform">
    <label for="lname" class="note" id="lnamel" hidden>Как тебя зовут</label><input id="lname" autocomplete="name" hidden style="margin-bottom:10px">
    <label for="lemail" class="note">Email</label><input id="lemail" type="email" autocomplete="email" required style="margin-bottom:10px">
    <label for="lpass" class="note">Пароль (не меньше 6 символов)</label><input id="lpass" type="password" autocomplete="current-password" minlength="6" required>
    <div class="btns"><button class="pri" id="lgo" type="submit">Войти</button><button type="button" id="lswitch">У меня ещё нет аккаунта</button></div>
    <p class="res" id="lerr" role="status"></p>
  </form></div></div></div>`;
}
function bindLogin() {
  let signup = false;
  $('lswitch').onclick = () => {
    signup = !signup;
    $('lname').hidden = $('lnamel').hidden = !signup;
    $('lgo').textContent = signup ? 'Зарегистрироваться' : 'Войти';
    $('lswitch').textContent = signup ? 'У меня уже есть аккаунт' : 'У меня ещё нет аккаунта';
  };
  $('lform').onsubmit = async e => {
    e.preventDefault();
    const email = $('lemail').value.trim(), password = $('lpass').value, name = $('lname').value.trim();
    $('lerr').className = 'res'; $('lerr').textContent = 'Секунду…';
    const r = signup
      ? await sb.auth.signUp({ email, password, options: { data: { name: name || email.split('@')[0] } } })
      : await sb.auth.signInWithPassword({ email, password });
    if (r.error) { $('lerr').className = 'res no'; $('lerr').textContent = 'Ошибка: ' + r.error.message; return; }
    if (signup && !r.data.session) { $('lerr').className = 'res ok'; $('lerr').textContent = 'Почти готово: подтверди email по ссылке из письма и войди.'; }
  };
}

// ---------- boot ----------
let loadedFor = null;
async function loadStudents() {
  if (!isOwner) return;
  const { data } = await sb.from('progress').select('user_id,name,data,updated_at').order('updated_at', { ascending: false });
  students = (data || []).map(r => ({ id: r.user_id, name: r.name, data: r.data || {} }))
    .sort((a, b) => (a.id === me) - (b.id === me));
  const h = location.hash.slice(1);
  if (h === 'mentor' && !(document.activeElement && document.activeElement.matches('textarea'))) render(); else nav();
}
async function loadMessage() {
  const { data } = await sb.from('messages').select('msg,at').eq('user_id', me).maybeSingle();
  const was = JSON.stringify(mentorMsg);
  mentorMsg = data && data.msg ? { msg: data.msg, at: Date.parse(data.at) } : null;
  if (was !== JSON.stringify(mentorMsg) && (location.hash.slice(1) || 'home') === 'home') render();
}
async function onSession(session) {
  authReady = true;
  const uid = session && session.user ? session.user.id : null;
  $('logout').hidden = !uid;
  if (uid && uid === loadedFor) return;
  me = uid; isOwner = false; students = []; mentorMsg = null;
  if (!me) { loadedFor = null; mode = 'wait'; setSync('не выполнен вход'); render(); return; }
  loadedFor = me;
  myName = (session.user.user_metadata && session.user.user_metadata.name) || session.user.email;
  setSync('загружаю…');
  const [p, m] = await Promise.all([
    sb.from('progress').select('data').eq('user_id', me).maybeSingle(),
    sb.from('mentors').select('user_id').eq('user_id', me).maybeSingle()
  ]);
  if (p.error) { mode = 'local'; setSync(); render(); return; }
  mode = 'db';
  if (p.data) { prog = { ...blank(), ...(p.data.data || {}) }; persistLocal(); }
  else pushRemote(); // first login: carry over anything done in this browser
  isOwner = !!m.data;
  await loadMessage();
  setSync(); render();
  if (isOwner) loadStudents();
}
render(); setSync();
if (sb) {
  $('logout').onclick = async () => { await sb.auth.signOut(); try { localStorage.removeItem(LKEY); } catch (e) {} prog = blank(); };
  sb.auth.onAuthStateChange((ev, session) => { setTimeout(() => onSession(session), 0); });
  sb.auth.getSession().then(r => onSession(r.data.session)).catch(() => { authReady = true; mode = 'local'; setSync(); render(); });
  setInterval(() => { if (document.visibilityState === 'visible' && me) { loadStudents(); loadMessage(); } }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && me) { loadStudents(); loadMessage(); } });
}
}

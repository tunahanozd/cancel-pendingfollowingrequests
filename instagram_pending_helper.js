/**
 * Instagram Pending Request Helper (yarı otomatik, arayüz tabanlı)
 *
 * API KULLANMAZ. Instagram'ın kendi arayüzündeki düğmelere tıklar, yani elle yaptığınla aynı yol.
 *
 * KULLANIM
 * 1. instagram.com'da giriş yapılı sekmede F12 > Console, bu dosyanın tamamını yapıştır, Enter.
 * 2. Instagram veri dosyanı (pending_follow_requests.html / .json) yükle.
 * 3. "Başlat"a bas -> ayrı bir pencere açılır ve sırayla profiller gelir.
 * 4. Hesap karşına gelince:  Enter (veya C)  = iptal et   |   S = atla
 *    (İstersen düğmeye kendin de tıklayabilirsin; script anlar ve sonrakine geçer.)
 *
 * Tarayıcı açılır pencereyi engellerse adres çubuğundaki izin simgesinden izin ver.
 */
(function () {
    'use strict';

    const CFG = {
        DONE_KEY: 'ig_helper_done_v1',
        DEFAULT_CAP: 150,      // bir oturumda en fazla bu kadar iptal (0 = sınırsız)
        GAP_MIN: 1500,         // iptalden sonra sonraki profile geçmeden önce bekleme (ms)
        GAP_MAX: 3500,
        AUTO_MIN: 7000,        // "otomatik" modda tuşsuz bekleme aralığı (ms)
        AUTO_MAX: 15000,
        SETTLE_TIMEOUT: 14000,
        HUMAN_MIN: 6000,       // otomatik modda hesap başına bekleme (ms), iki zarın ortalaması gibi dağılır
        HUMAN_MAX: 18000,
        LONG_PAUSE_CHANCE: 0.1,// zaman zaman daha uzun duraklama
        LONG_MIN: 25000,
        LONG_MAX: 50000,
        BREAK_EVERY_MIN: 10,   // her 10-20 iptalde bir uzun mola
        BREAK_EVERY_MAX: 20,
        BREAK_MIN: 180000,     // 3-8 dk
        BREAK_MAX: 480000,
        AUTO_DEFAULT_CAP: 100, // otomatik modda üst limit
        MAX_CONSEC_FAILS: 3    // üst üste bu kadar hata olursa dur
    };

    // Hız ön ayarları: bekleme aralıkları (ms) ve mola sıklığı
    const PRESETS = {
        safe:  { HUMAN_MIN: 6000, HUMAN_MAX: 18000, GAP_MIN: 1500, GAP_MAX: 3500, BREAK_EVERY_MIN: 10, BREAK_EVERY_MAX: 20, BREAK_MIN: 180000, BREAK_MAX: 480000 },
        fast:  { HUMAN_MIN: 3000, HUMAN_MAX: 8000,  GAP_MIN: 1000, GAP_MAX: 2200, BREAK_EVERY_MIN: 25, BREAK_EVERY_MAX: 40, BREAK_MIN: 120000, BREAK_MAX: 240000 },
        turbo: { HUMAN_MIN: 1500, HUMAN_MAX: 4000,  GAP_MIN: 700,  GAP_MAX: 1500, BREAK_EVERY_MIN: 40, BREAK_EVERY_MAX: 60, BREAK_MIN: 90000,  BREAK_MAX: 180000 }
    };

    const S = {
        queue: [], idx: 0, running: false, popup: null,
        ok: 0, skipped: 0, notfound: 0, already: 0, total: 0,
        auto: false, cap: CFG.DEFAULT_CAP, ctl: null, overlayMsg: '', dlgLogged: false,
        fails: 0, sinceBreak: 0, nextBreak: 15, wake: null
    };

    let tickWorker = null, tickId = 0;
    const tickWaiters = new Map();
    try {
        const wurl = URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'], { type: 'text/javascript' }));
        tickWorker = new Worker(wurl);
        tickWorker.onmessage = e => { const w = tickWaiters.get(e.data); if (w) { tickWaiters.delete(e.data); w.r(); } };
        tickWorker.onerror = () => {      // CSP vb. engellerse normal zamanlayıcıya dön
            tickWorker = null;
            tickWaiters.forEach(w => setTimeout(w.r, Math.max(0, w.end - Date.now())));
            tickWaiters.clear();
        };
    } catch (e) { tickWorker = null; }
    const sleep = ms => new Promise(r => {
        if (!tickWorker) return setTimeout(r, ms);
        const id = ++tickId;
        tickWaiters.set(id, { r, end: Date.now() + ms });
        try { tickWorker.postMessage({ id, ms }); } catch (e) { tickWaiters.delete(id); setTimeout(r, ms); }
    });
    const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;

    // Küçük harf, Türkçe karakterleri ve kesme işaretlerini sadeleştir
    function norm(t) {
        return String(t || '').toLocaleLowerCase('tr').replace(/ı/g, 'i')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[’'`]/g, '').replace(/\s+/g, ' ').trim();
    }

    /* ---------------- Kalıcı ilerleme ---------------- */
    function loadDone() {
        try { return new Set(JSON.parse(localStorage.getItem(CFG.DONE_KEY) || '[]')); } catch (e) { return new Set(); }
    }
    function markDone(u) {
        try { const s = loadDone(); s.add(u.toLowerCase()); localStorage.setItem(CFG.DONE_KEY, JSON.stringify([...s])); } catch (e) {}
    }

    /* ---------------- Ana panel ---------------- */
    const css = `
    #igh-ui{position:fixed;top:16px;right:16px;width:400px;background:#fff;color:#262626;border:2px solid #e1306c;border-radius:12px;padding:16px;z-index:999999;font:13px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.15)}
    #igh-ui h3{margin:0 0 10px;font-size:16px;color:#e1306c}
    #igh-ui button{background:#e1306c;color:#fff;border:0;border-radius:6px;padding:8px 14px;margin:6px 6px 0 0;font-weight:600;cursor:pointer}
    #igh-ui button:disabled{background:#ccc;cursor:not-allowed}
    #igh-ui label{display:block;margin:6px 0}
    #igh-ui .bar{height:14px;background:#efefef;border-radius:7px;overflow:hidden;margin:8px 0}
    #igh-ui .fill{height:100%;width:0;background:linear-gradient(45deg,#f09433,#dc2743,#bc1888)}
    #igh-log{max-height:200px;overflow:auto;background:#fafafa;border-radius:6px;padding:8px;margin-top:8px;font-size:12px}
    #igh-log div{padding:2px 0;border-bottom:1px solid #eee}
    #igh-log .ok{color:#0a7d2c}#igh-log .err{color:#ed4956}#igh-log .skip{color:#b8860b}#igh-log .info{color:#777}`;

    function buildUI() {
        const old = document.getElementById('igh-ui'); if (old) old.remove();
        const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
        const ui = document.createElement('div'); ui.id = 'igh-ui';
        ui.innerHTML = `
            <h3>📤 Pending Request Helper</h3>
            <input type="file" id="igh-file" accept=".html,.json">
            <label>Hız: <select id="igh-speed"><option value="safe">Güvenli (yavaş)</option><option value="fast" selected>Hızlı</option><option value="turbo">Çok hızlı (riskli)</option></select></label>
            <label>Oturum limiti: <input type="number" id="igh-cap" value="500" min="0" style="width:70px"> iptal (0 = sınırsız)</label>
            <label><input type="checkbox" id="igh-auto" checked> 🤖 Otomatik mod: kendisi iptal eder (6-18 sn rastgele bekleme, 3-8 dk molalar, uyarı görünce durur)</label>
            <div id="igh-stats" style="margin-top:6px">Dosya yükle.</div>
            <div class="bar"><div class="fill" id="igh-fill"></div></div>
            <div id="igh-status" style="font-weight:600;margin:4px 0">Hazır</div>
            <button id="igh-start" disabled>▶ Başlat</button>
            <button id="igh-stop" disabled>⏹ Durdur</button>
            <button id="igh-reset" style="background:#8e8e8e">🗑 Kayıtlı ilerlemeyi sıfırla</button>
            <div id="igh-log"></div>`;
        document.body.appendChild(ui);
        document.getElementById('igh-file').addEventListener('change', onFile);
        document.getElementById('igh-start').addEventListener('click', start);
        document.getElementById('igh-stop').addEventListener('click', stop);
        document.getElementById('igh-reset').addEventListener('click', () => {
            try { localStorage.removeItem(CFG.DONE_KEY); } catch (e) {}
            log('Kayıtlı ilerleme silindi. Dosyayı yeniden yükle.', 'skip');
        });
        document.addEventListener('keydown', onKey, true);
    }

    function log(msg, cls) {
        const c = document.getElementById('igh-log'); if (!c) return;
        const d = document.createElement('div'); d.className = cls || 'info';
        d.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
        c.insertBefore(d, c.firstChild);
        while (c.children.length > 200) c.removeChild(c.lastChild);
        console.log('[IG Helper]', msg);
    }
    function setStatus(t) { const e = document.getElementById('igh-status'); if (e) e.textContent = t; }
    function stats() {
        const rem = Math.max(0, S.queue.length - S.idx);
        const e = document.getElementById('igh-stats');
        if (e) e.textContent = `Kalan: ${rem} | İptal: ${S.ok} | Atlanan: ${S.skipped} | Bulunamayan: ${S.notfound} | Önceden bitmiş: ${S.already}`;
        const f = document.getElementById('igh-fill');
        if (f) f.style.width = (S.queue.length ? (S.idx / S.queue.length) * 100 : 0) + '%';
    }

    /* ---------------- Dosya okuma ---------------- */
    function parseUsernames(text, fileName) {
        const out = [];
        if (/\.json$/i.test(fileName)) {
            const data = JSON.parse(text);
            const list = data.relationships_follow_requests_sent || data.follow_requests_sent ||
                data.pending_follow_requests || (Array.isArray(data) ? data : []);
            list.forEach(item => {
                let u = null;
                if (typeof item === 'string') u = item;
                else if (item.string_list_data && item.string_list_data[0]) u = item.string_list_data[0].value;
                else if (item.username) u = item.username;
                else if (item.href) { const m = item.href.match(/instagram\.com\/(?:_u\/)?([^\/?#]+)/); u = m && m[1]; }
                if (u) out.push(u);
            });
            return out;
        }
        const doc = new DOMParser().parseFromString(text, 'text/html');
        doc.querySelectorAll('td').forEach(td => {
            const t = norm(td.textContent);
            if (t === 'kullanici adi' || t === 'username') {
                const v = td.nextElementSibling && td.nextElementSibling.textContent.trim();
                if (v && /^[a-zA-Z0-9._]{1,30}$/.test(v)) out.push(v);
            }
        });
        if (out.length) return out;
        const reserved = ['explore', 'accounts', 'direct', 'p', 'tv', 'reel', 'reels', 'stories'];
        doc.querySelectorAll('a[href*="instagram.com/"]').forEach(a => {
            const m = (a.getAttribute('href') || '').match(/instagram\.com\/(?:_u\/)?([^\/?#]+)/);
            if (m && !reserved.includes(m[1]) && /^[a-zA-Z0-9._]{1,30}$/.test(m[1])) out.push(m[1]);
        });
        return out;
    }

    function onFile(ev) {
        const file = ev.target.files[0]; if (!file) return;
        const rd = new FileReader();
        rd.onload = e => {
            try {
                const names = parseUsernames(e.target.result, file.name);
                const done = loadDone(), seen = new Set(), q = []; let already = 0;
                names.forEach(n => {
                    const k = n.toLowerCase();
                    if (seen.has(k)) return; seen.add(k);
                    if (done.has(k)) { already++; return; }
                    q.push(n);
                });
                Object.assign(S, { queue: q, idx: 0, ok: 0, skipped: 0, notfound: 0, already, total: seen.size });
                if (!q.length) { log('İşlenecek hesap bulunamadı (hepsi önceden bitmiş olabilir).', 'skip'); }
                else log(`${seen.size} hesap bulundu, ${already} tanesi önceden bitmiş, ${q.length} kuyrukta.`, 'ok');
                document.getElementById('igh-start').disabled = q.length === 0;
                stats();
            } catch (err) { log('Dosya okunamadı: ' + err.message, 'err'); }
        };
        rd.readAsText(file);
    }

    /* ---------------- Popup okuma / tıklama ---------------- */
    const alive = () => S.popup && !S.popup.closed;
    function pdoc() { try { return alive() ? S.popup.document : null; } catch (e) { return null; } }

    function profileHeader(doc) { return doc.querySelector('main header') || doc.querySelector('header'); }
    function headerButtons(doc) {
        const h = profileHeader(doc); if (!h) return [];
        return Array.from(h.querySelectorAll('button, [role="button"]'));
    }
    const RE_REQ = /^(istek gonderildi|istek gonderilmis|requested|request sent)$/;
    const RE_FOLLOW = /^(takip et|follow|geri takip et|follow back)$/;
    const RE_FOLLOWING = /^(takiptesin|takip ediliyor|following)$/;

    function findRequestedButton(doc) {
        return headerButtons(doc).find(b => RE_REQ.test(norm(b.innerText || b.textContent))) || null;
    }

    // Instagram'ın kısıtlama/uyarı pencereleri (sadece dialog içinde aranır, biyografi gibi yerlere bakılmaz)
    const RE_BLOCK = /(try again later|daha sonra tekrar dene|action blocked|islem engellendi|we restrict certain activity|bazi faaliyetleri kisitliyoruz|bazi islemleri kisitliyoruz|suspicious|supheli|temporarily blocked|gecici olarak engellen)/;
    function isBlocked() {
        const doc = pdoc(); if (!doc || !doc.body) return false;
        const txt = Array.from(doc.querySelectorAll('div[role="dialog"]')).map(d => norm(d.innerText || d.textContent)).join(' ');
        return RE_BLOCK.test(txt);
    }

    function readState(u) {
        const doc = pdoc(); if (!doc || !doc.body) return 'unknown';
        let path = ''; try { path = S.popup.location.pathname.toLowerCase(); } catch (e) {}
        if (path && !path.startsWith('/' + u.toLowerCase())) return 'unknown';   // yönlendirme / giriş sayfası
        const head = norm(doc.body.innerText || doc.body.textContent || '').slice(0, 600);
        if (/sayfa mevcut degil|ulasilamiyor|page isnt available|sorry, this page/.test(head)) return 'notfound';
        const labels = headerButtons(doc).map(b => norm(b.innerText || b.textContent));
        if (labels.some(l => RE_REQ.test(l))) return 'requested';
        if (labels.some(l => RE_FOLLOWING.test(l))) return 'following';
        if (labels.some(l => RE_FOLLOW.test(l))) return 'follow';
        return 'unknown';
    }

    async function doCancel(u) {
        const doc = pdoc(); if (!doc) return false;
        const btn = findRequestedButton(doc);
        if (!btn) { log('"İstek gönderildi" düğmesi bulunamadı; elle tıklayabilirsin, ben algılarım.', 'skip'); return false; }
        btn.click();
        let dlg = null;
        for (let i = 0; i < 24; i++) {
            await sleep(250);
            if (readState(u) === 'follow') return true;          // onay penceresi olmadan iptal olmuş
            dlg = doc.querySelector('div[role="dialog"]');
            if (dlg) break;
        }
        if (!dlg) { log('Onay penceresi çıkmadı; elle tamamla, ben algılarım.', 'skip'); return false; }
        await sleep(300);
        if (RE_BLOCK.test(norm(dlg.innerText || dlg.textContent))) return 'blocked';
        const items = Array.from(dlg.querySelectorAll('button, [role="button"]'));
        const labels = items.map(b => (b.innerText || b.textContent || '').trim()).filter(Boolean);
        if (!S.dlgLogged) { S.dlgLogged = true; log('Onay penceresi düğmeleri: ' + labels.join(' | '), 'info'); }
        const CONFIRM = /(takibi birak|unfollow|istegi (iptal|geri)|cancel (follow )?request|takip istegi|remove request)/;
        const CANCEL = /^(iptal|cancel|vazgec|kapat|close|hayir|not now|simdi degil)$/;
        const target = items.find(b => { const l = norm(b.innerText || b.textContent); return CONFIRM.test(l) && !CANCEL.test(l); });
        if (!target) { log('Onay düğmesi tanınmadı; elle tıkla, ben algılarım.', 'skip'); return false; }
        target.click();
        return true;
    }

    async function verifyCancelled(u) {
        for (let i = 0; i < 28; i++) {                 // ~7 sn
            await sleep(250);
            if (readState(u) === 'follow') return true;
        }
        return false;
    }

    /* ---------------- Popup üstü panel + tuşlar ---------------- */
    function setOverlay(msg) { S.overlayMsg = msg; ensureOverlay(); }

    function ensureOverlay() {
        const doc = pdoc(); if (!doc || !doc.body) return;
        let ov = doc.getElementById('igh-overlay');
        if (!ov) {
            ov = doc.createElement('div'); ov.id = 'igh-overlay';
            ov.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;background:#111;color:#fff;padding:10px 14px;border-radius:12px;font:14px system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.45);display:flex;gap:10px;align-items:center;max-width:95vw';
            const t = doc.createElement('span'); t.id = 'igh-txt'; ov.appendChild(t);
            const mk = (label, fn, bg) => {
                const b = doc.createElement('button'); b.textContent = label;
                b.style.cssText = `background:${bg};color:#fff;border:0;border-radius:8px;padding:8px 12px;font-weight:600;cursor:pointer`;
                b.onclick = e => { e.preventDefault(); e.stopPropagation(); fn(); };
                return b;
            };
            ov.appendChild(mk('İptal et (Enter)', () => S.ctl && S.ctl.resolve('cancel'), '#e1306c'));
            ov.appendChild(mk('Atla (S)', () => S.ctl && S.ctl.resolve('skip'), '#555'));
            doc.body.appendChild(ov);
            doc.addEventListener('keydown', onKey, true);
        }
        const t = doc.getElementById('igh-txt'); if (t) t.textContent = S.overlayMsg;
    }

    function onKey(e) {
        if (!S.running || !S.ctl) return;
        const t = e.target;
        if (t && (/^(input|textarea|select)$/i.test(t.tagName) || t.isContentEditable)) return;
        const k = (e.key || '').toLowerCase();
        if (k === 'enter' || k === 'c') { e.preventDefault(); e.stopPropagation(); S.ctl.resolve('cancel'); }
        else if (k === 's') { e.preventDefault(); e.stopPropagation(); S.ctl.resolve('skip'); }
    }

    /* ---------------- Akış ---------------- */
    async function navigate(u) {
        const w = S.popup;
        try { w.__ighMark = 1; } catch (e) {}
        w.location.href = location.origin + '/' + encodeURIComponent(u) + '/';
        const t0 = Date.now();
        while (Date.now() - t0 < CFG.SETTLE_TIMEOUT) {
            await sleep(300);
            try { if (!w.__ighMark && w.document.readyState === 'complete') break; } catch (e) {}
        }
    }

    async function settle(u) {
        let prev = null;
        const t0 = Date.now();
        while (Date.now() - t0 < 12000 && S.running && alive()) {
            await sleep(300);
            ensureOverlay();
            if (isBlocked()) return 'blocked';
            const st = readState(u);
            if (st !== 'unknown' && st === prev) return st;
            prev = st;
        }
        return 'unknown';
    }

    function humanDwell() {
        if (Math.random() < CFG.LONG_PAUSE_CHANCE) return rand(CFG.LONG_MIN, CFG.LONG_MAX);
        return Math.round((rand(CFG.HUMAN_MIN, CFG.HUMAN_MAX) + rand(CFG.HUMAN_MIN, CFG.HUMAN_MAX)) / 2);
    }

    async function countdown(ms, label) {
        const end = Date.now() + ms;
        while (S.running && alive() && Date.now() < end) {
            const left = Math.ceil((end - Date.now()) / 1000);
            setStatus(`${label}: ${Math.floor(left / 60)}dk ${left % 60}sn`);
            setOverlay(`${label}... ${Math.floor(left / 60)}dk ${left % 60}sn`);
            await sleep(1000);
        }
    }

    function waitAction(u) {
        return new Promise(resolve => {
            let over = false;
            const finish = v => { if (over) return; over = true; S.ctl = null; resolve(v); };
            S.ctl = { resolve: finish };
            (async () => {
                const autoAt = S.auto ? Date.now() + humanDwell() : 0;
                while (!over) {
                    await sleep(500);
                    if (over) break;
                    if (!S.running || !alive()) return finish('stop');
                    if (isBlocked()) return finish('blocked');
                    if (readState(u) === 'follow') return finish('done');          // kullanıcı elle iptal etti
                    if (autoAt) {
                        const left = Math.max(0, Math.ceil((autoAt - Date.now()) / 1000));
                        setOverlay(`@${u} — ${left} sn sonra otomatik iptal (S = atla)`);
                        if (Date.now() >= autoAt) return finish('cancel');
                    } else ensureOverlay();
                }
            })();
        });
    }

    function releaseWake() { if (S.wake) { try { S.wake.release(); } catch (e) {} S.wake = null; } }

    async function run() {
        S.running = true; S.fails = 0; S.sinceBreak = 0;
        S.nextBreak = rand(CFG.BREAK_EVERY_MIN, CFG.BREAK_EVERY_MAX);
        document.getElementById('igh-start').disabled = true;
        document.getElementById('igh-stop').disabled = false;
        const haltBlocked = () => {
            log('🛑 Instagram bir uyarı/kısıtlama penceresi gösterdi. Hemen durdum. Pencerede ne yazdığına bak, 24-48 saat bekle, sonra daha düşük limitle dene.', 'err');
            S.running = false;
        };

        while (S.running && S.idx < S.queue.length) {
            if (S.cap && S.ok >= S.cap) {
                log(`Oturum limiti (${S.cap}) doldu. Hesabı korumak için durdum; yarın aynı dosyayı yükleyip devam et.`, 'ok');
                break;
            }
            if (!alive()) { log('Pencere kapatıldı, durdu. İlerleme kayıtlı.', 'skip'); break; }

            const u = S.queue[S.idx];
            stats();
            setStatus(`Yükleniyor: @${u} (${S.idx + 1}/${S.queue.length})`);
            setOverlay(`@${u} yükleniyor...`);
            await navigate(u);
            const st = await settle(u);

            if (st === 'blocked') { haltBlocked(); break; }
            if (st === 'follow') { log(`@${u}: istek zaten yok, atlandı`, 'skip'); markDone(u); S.skipped++; S.idx++; await sleep(rand(500, 1000)); continue; }
            if (st === 'following') { log(`@${u}: isteğin KABUL edilmiş (takip ediyorsun), dokunulmadı`, 'skip'); markDone(u); S.skipped++; S.idx++; await sleep(rand(500, 1000)); continue; }
            if (st === 'notfound') { log(`@${u}: hesap bulunamadı (silinmiş/adı değişmiş/engelli), atlandı`, 'skip'); markDone(u); S.notfound++; S.idx++; await sleep(rand(500, 1000)); continue; }

            let finished = false;
            while (S.running && !finished) {
                const cur = readState(u);
                if (S.auto && cur !== 'requested') {
                    S.fails++; S.skipped++; S.idx++; finished = true;
                    log(`@${u}: sayfa durumu anlaşılamadı, otomatik modda atlandı (${S.fails}/${CFG.MAX_CONSEC_FAILS})`, 'skip');
                    break;
                }
                setOverlay(cur === 'requested' ? `@${u} — Enter = iptal et, S = atla` : `@${u} — durum anlaşılamadı. Elle iptal et ya da S ile atla`);
                setStatus(`Sıra: @${u} (${S.idx + 1}/${S.queue.length})`);
                const act = await waitAction(u);

                if (act === 'stop') { finished = true; break; }
                if (act === 'blocked') { haltBlocked(); finished = true; break; }
                if (act === 'skip') { log(`@${u}: atlandı (kayıt edilmedi, sonra tekrar gelir)`, 'skip'); S.skipped++; S.idx++; finished = true; break; }

                let success = act === 'done';
                if (act === 'cancel') {
                    setOverlay(`@${u} iptal ediliyor...`);
                    const clicked = await doCancel(u);
                    if (clicked === 'blocked') { haltBlocked(); finished = true; break; }
                    if (clicked) success = await verifyCancelled(u);
                    if (!success) {
                        if (S.auto) {
                            S.fails++; S.skipped++; S.idx++; finished = true;
                            log(`@${u}: iptal doğrulanamadı, atlandı (${S.fails}/${CFG.MAX_CONSEC_FAILS})`, 'err');
                            break;
                        }
                        log(`@${u}: iptal doğrulanamadı, elle tamamla ya da S ile atla.`, 'err');
                        continue;
                    }
                }
                if (success) {
                    S.ok++; S.fails = 0; S.sinceBreak++; markDone(u); S.idx++; finished = true;
                    log(`✓ @${u} iptal edildi (${S.ok})`, 'ok');
                    stats();
                    setOverlay('✓ Tamam, sıradaki yükleniyor...');
                    await sleep(rand(CFG.GAP_MIN, CFG.GAP_MAX));
                }
            }
            if (!S.running) break;

            if (S.fails >= CFG.MAX_CONSEC_FAILS) {
                log(`🛑 Üst üste ${CFG.MAX_CONSEC_FAILS} hata. Instagram arayüzü değişmiş ya da oturum düşmüş olabilir. Durdum; ilk log satırlarına bak.`, 'err');
                break;
            }
            if (S.auto && S.running && S.sinceBreak >= S.nextBreak && S.idx < S.queue.length) {
                const ms = rand(CFG.BREAK_MIN, CFG.BREAK_MAX);
                S.sinceBreak = 0; S.nextBreak = rand(CFG.BREAK_EVERY_MIN, CFG.BREAK_EVERY_MAX);
                log(`😴 Mola: ${Math.round(ms / 6000) / 10} dk`, 'info');
                await countdown(ms, 'Mola');
            }
        }

        S.running = false;
        releaseWake();
        document.getElementById('igh-stop').disabled = true;
        document.getElementById('igh-start').disabled = S.idx >= S.queue.length;
        stats();
        if (S.idx >= S.queue.length) { setStatus('✅ Hepsi bitti'); log(`Bitti. İptal: ${S.ok}, atlanan: ${S.skipped}, bulunamayan: ${S.notfound}`, 'ok'); }
        else setStatus('⏹ Durdu (ilerleme kayıtlı)');
    }

    function start() {
        if (!S.queue.length) return;
        S.cap = parseInt(document.getElementById('igh-cap').value, 10) || 0;
        S.auto = document.getElementById('igh-auto').checked;
        const speed = document.getElementById('igh-speed').value;
        Object.assign(CFG, PRESETS[speed] || PRESETS.fast);
        log(`Hız: ${speed} | Limit: ${S.cap || 'yok'} | Mod: ${S.auto ? 'otomatik' : 'tuşlu'}`, 'info');
        if (!alive()) {
            S.popup = window.open('about:blank', 'ighPopup', 'width=1100,height=850');
            if (!S.popup) { alert('Açılır pencere engellendi. Adres çubuğundan bu site için izin verip tekrar Başlat\'a bas.'); return; }
        }
        // Ekranın uyumasını engelle (destekleniyorsa)
        try {
            if (navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { S.wake = w; log('Ekran uyku kilidi alındı.', 'info'); }).catch(() => log('Ekran uyku kilidi alınamadı; bilgisayarın uyku/ekran koruyucu ayarını elle kapat.', 'skip'));
        } catch (e) {}
        run();
    }

    function stop() {
        S.running = false;
        if (S.ctl) S.ctl.resolve('stop');
        releaseWake();
        log('Durduruldu', 'skip');
    }

    buildUI();
    window.__igh = { S, CFG, readState, doCancel, parseUsernames, norm };   // hata ayıklama için
    log('Hazır. Veri dosyanı yükle. Enter/C = iptal et, S = atla.', 'ok');
})();

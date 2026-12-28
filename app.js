'use strict';
/* Talep Arşivi: tüm veriler bu cihazda (IndexedDB) tutulur, hiçbir yere gönderilmez. */
const SURUM = '29'; // her güncellemede surum.json ile birlikte artırılır
const $ = s => document.querySelector(s), app = $('#app');
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const trDate = s => s ? s.split('-').reverse().join('.') : '';
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const ayAd = m => `${AYLAR[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
const fold = s => String(s ?? '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
const TIP = ['Metraj', 'Kartela', 'Numune topu'];
const tipler = o => TIP.filter(v => String(o.tip || '').split(', ').includes(v)); // birden fazla tip 'Metraj, Kartela' diye saklanır
const DURUM = { devam: 'Devam ediyor', tamam: 'Tamamlandı', iptal: 'İptal edildi' };

/* ---------- Veritabanı ---------- */
let db, recs = [], jobs = [], drafts = {}, draftIs, lastBackup = 0;
const openDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('kumas-talep-takip', 1);
  r.onupgradeneeded = () => { for (const s of ['records', 'photos', 'jobs', 'meta']) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const rq = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const get = (s, id) => rq(db.transaction(s).objectStore(s).get(id));
const all = s => rq(db.transaction(s).objectStore(s).getAll());
function write(s, fn) {
  return new Promise((ok, no) => {
    const t = db.transaction(s, 'readwrite'); fn(t.objectStore(s));
    t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error);
  }).catch(e => { toast(e?.name === 'QuotaExceededError' ? 'Telefonda yer kalmadı, kaydedilemedi' : 'Kaydedilemedi, tekrar deneyin'); throw e; });
}
const put = (s, o) => write(s, st => st.put(o));
const del = (s, id) => write(s, st => st.delete(id));
const saveRec = r => { r.updatedAt = Date.now(); return put('records', r); };
const saveJob = j => { j.updatedAt = Date.now(); return put('jobs', j); };
const saveDraft = o => put('meta', { id: o.kind === 'talep' ? 'draft' : 'draftS', v: o });
const simdiki = () => drafts[location.hash.startsWith('#sundugum') ? 'sunum' : 'talep'];
const saveDraftIs = () => put('meta', { id: 'draftIs', v: draftIs });
const newItem = () => ({ id: uid(), detay: '', photos: [] });
const newDraftIs = () => ({ items: [newItem()] });
const newDraft = kind => ({ kind, photos: [], kaynak: 'Rakip marka' });

/* Kod: harf-yıl-ay-sıra, ör. M-26-12-001. Sıra her harf ve ay için 001'den başlar.
   Sayaç ve kayıt aynı işlemde yazılır; silinen kaydın kodu tekrar verilmez, kod sonradan değişmez. */
const HARF = { 'Metraj': 'M', 'Kartela': 'K', 'Numune topu': 'N' };
function addRecord(rec) {
  const pre = `${rec.kind === 'talep' ? HARF[tipler(rec)[0]] : 'T'}-${rec.date.slice(2, 4)}-${rec.date.slice(5, 7)}-`;
  const son = Math.max(0, ...recs.filter(r => r.code.startsWith(pre)).map(r => +r.code.slice(pre.length)));
  return new Promise((ok, no) => {
    const t = db.transaction(['meta', 'records'], 'readwrite'), m = t.objectStore('meta');
    m.get('sayac' + pre).onsuccess = e => {
      const n = Math.max(son, e.target.result?.v || 0) + 1;
      rec.code = pre + String(n).padStart(3, '0');
      m.put({ id: 'sayac' + pre, v: n }); t.objectStore('records').put(rec);
    };
    t.oncomplete = () => ok(rec); t.onabort = t.onerror = () => no(t.error);
  });
}

/* ---------- Fotoğraf ---------- */
const thumbs = new Map();
function shrink(img, max, q) {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('görsel')), 'image/jpeg', q));
}
async function addPhoto(file) {
  const u = URL.createObjectURL(file), img = new Image();
  try {
    img.src = u; await img.decode();
    const p = { id: uid(), full: await shrink(img, 1600, .82), thumb: await shrink(img, 360, .8) };
    await put('photos', p); return p.id;
  } finally { URL.revokeObjectURL(u); }
}
async function thumbUrl(id) {
  if (!thumbs.has(id)) { const p = await get('photos', id); if (!p) return ''; thumbs.set(id, URL.createObjectURL(p.thumb)); }
  return thumbs.get(id);
}
const lazy = new IntersectionObserver(es => es.forEach(async e => {
  if (!e.isIntersecting) return; lazy.unobserve(e.target);
  const u = await thumbUrl(e.target.dataset.ph); if (u) e.target.src = u;
}), { rootMargin: '400px' });
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const thumb = (id, alt = '') => id ? `<img class="sw" src="${BLANK}" data-ph="${id}" alt="${h(alt)}">` : '<span class="sw"></span>';
const recPhotos = r => [...r.photos, ...(r.getirilen || []).flatMap(g => g.photos)];
async function dropPhotos(ids) {
  if (ids.length) await write('photos', st => ids.forEach(i => st.delete(i)));
  ids.forEach(i => { if (thumbs.has(i)) { URL.revokeObjectURL(thumbs.get(i)); thumbs.delete(i); } });
}
async function cleanOrphans() { // yarım kalmış, hiçbir kayda bağlı olmayan eski görseller
  const used = new Set([...recs.flatMap(recPhotos), ...jobs.flatMap(j => j.photos), ...drafts.talep.photos, ...drafts.sunum.photos, ...draftIs.items.flatMap(i => i.photos)]);
  const keys = await rq(db.transaction('photos').objectStore('photos').getAllKeys());
  const old = Date.now() - 2 * 864e5;
  await dropPhotos(keys.filter(k => !used.has(k) && parseInt(k.split('-')[0], 36) < old));
}

/* ---------- Yazım düzeni ---------- */
// marka adları tamamen büyük; kişi, tedarikçi ve model her kelimenin baş harfi büyük; uzun metinlerde yalnızca ilk harf; not ve açıklama yazıldığı gibi
const YAZIM = { marka: 'BUYUK', rakip: 'BUYUK', talepEden: 'Bas', kime: 'Bas', tedarikci: 'Bas', model: 'Bas', sozlu: 'ilk', detay: 'ilk' };
const buyut = x => x.toLocaleUpperCase('tr');
function yazim(f, v) {
  const y = YAZIM[f]; v = String(v ?? '');
  if (y === 'BUYUK') return buyut(v);
  if (y === 'Bas') return v.toLocaleLowerCase('tr').replace(/(^|[\s\-./&(])(\p{L})/gu, (_, a, b) => a + buyut(b));
  if (y === 'ilk') return v.replace(/^(\s*)(\p{L})/u, (_, a, b) => a + buyut(b));
  return v;
}
const klavye = f => `autocapitalize="${{ BUYUK: 'characters', Bas: 'words', ilk: 'sentences' }[YAZIM[f]] || 'none'}"`;
function duzelt(t) { // imleci yerinde tutarak alandaki yazıyı düzeltir
  const v = yazim(t.dataset.f, t.value); if (v === t.value) return;
  const a = t.selectionStart, b = t.selectionEnd; t.value = v; if (document.activeElement === t) t.setSelectionRange(a, b);
}

/* ---------- Arayüz parçaları ---------- */
let tt;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); }
function dialog(html) { const d = $('#dlg'); if (d.open) d.close(); d.innerHTML = html; d.showModal(); return d; }
function ask(title, text, yes = 'Sil') {
  return new Promise(ok => {
    const d = dialog(`<h2>${h(title)}</h2><p>${h(text)}</p><div class="row"><button class="btn" value="0">Vazgeç</button><button class="btn del" value="1">${h(yes)}</button></div>`);
    let r = false; d.querySelectorAll('button').forEach(b => b.onclick = () => { r = b.value === '1'; d.close(); });
    d.addEventListener('close', () => ok(r), { once: true });
  });
}
const text = (o, f, label, { list, area, ph = '', opt } = {}) => `<label class="f"><span>${label}${opt ? ' <small>(isteğe bağlı)</small>' : ''}</span>${area
  ? `<textarea data-f="${f}" ${klavye(f)} placeholder="${h(ph)}">${h(o[f])}</textarea>`
  : `<input data-f="${f}" ${klavye(f)} value="${h(o[f])}" placeholder="${h(ph)}" autocomplete="off" ${list ? `list="dl-${list}"` : ''}>`}</label>`;
const date = (v, f, label) => `<label class="f"><span>${label}</span><input type="date" data-f="${f}" value="${h(v)}"></label>`;
const chips = (o, f, label, opts, scope) => `<fieldset class="f"><legend>${label}</legend><div class="chips">${opts.map(v =>
  `<label><input type="radio" name="${scope}-${f}" data-f="${f}" value="${v}" ${o[f] === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></fieldset>`;
const photos = (ids, label) => `<div class="f" data-photos><span>${label}</span><div class="photos">${ids.map((i, n) =>
  `<button type="button" data-view="${i}" aria-label="${n + 1}. görseli büyüt">${thumb(i)}</button>`).join('')}</div>
  <div class="row"><button type="button" class="btn" data-pick="cam">Fotoğraf çek</button><button type="button" class="btn" data-pick="gal">Fotoğraf arşivi</button></div></div>`;
const durumSel = r => `<select class="st" data-f="durum" data-s="${r.durum}">${Object.entries(DURUM).map(([k, v]) => `<option value="${k}" ${k === r.durum ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
const quick = r => `<div class="quick"><label>Talep durumu${durumSel(r)}</label><label>Karşılanma tarihi<input type="date" data-f="karsilanma" value="${h(r.karsilanma)}"></label></div>`;
const KENDI = 'Kendi geliştirmem';
const kaynakAd = r => r.kaynak === KENDI ? KENDI + (r.rakip ? `, ${r.rakip}` : '') : r.kaynak === 'Rakip marka' ? (r.rakip || 'Rakip marka') : (r.rakip ? `Piyasa, ${r.rakip}` : 'Piyasa');

function talepFields(o, scope) {
  return `<div class="row">${text(o, 'talepEden', 'Talep eden kişi', { list: 'talepEden' })}${text(o, 'marka', 'Marka Adı', { list: 'marka' })}</div>
  ${date(o.date || today(), 'date', 'Talep tarihi')}${chips(o, 'tip', 'Talep tipi', TIP, scope).replace(/type="radio"/g, 'type="checkbox"').replace(/value="([^"]+)" (checked)?/g, (_, v) => `value="${v}" ${tipler(o).includes(v) ? 'checked' : ''}`)}`;
}
function sunumFields(o, scope) {
  return `${chips(o, 'kaynak', 'Nerede gördüm?', ['Rakip marka', KENDI, ...(o.kaynak === 'Piyasa' ? ['Piyasa'] : [])], scope)}
  <div class="row">${o.kaynak === 'Rakip marka' ? text(o, 'rakip', 'Rakip marka adı', { list: 'rakip' }) : text(o, 'rakip', o.kaynak === KENDI ? 'Rakip marka' : 'Yer / firma', { opt: 1, list: 'rakip' })}${text(o, 'marka', 'Marka Adı', { list: 'marka', opt: 1 })}</div>
  <div class="row">${text(o, 'kime', 'Kime sundum', { list: 'talepEden', opt: 1, ph: 'Kişi adı' })}${date(o.date || today(), 'date', 'Tarih')}</div>`;
}
const aciklama = o => text(o, 'aciklama', 'Açıklama', { area: 1, opt: 1 });

/* ---------- Ekranlar ---------- */
let L = { kind: 'talep', q: '', durum: '', ay: '' }, ay = today().slice(0, 7), dayShown = today();

const CAM = '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', GAL = '<path d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5"/>';
const serit = (ids, ad = 'Araştırılan kumaş görseli') => `<div class="f gorsel"><span>${ad}</span><div class="serit${ids.length ? ' var' : ''}">
  <div class="dugme"><button type="button" data-pick="cam">${ikon(CAM)}${ids.length ? 'Çek' : 'Fotoğraf çek'}</button><button type="button" data-pick="gal">${ikon(GAL)}${ids.length ? 'Arşiv' : 'Fotoğraf arşivi'}</button></div>
  ${ids.length ? `<div class="kareler">${ids.map((i, n) => `<button type="button" class="foto" data-view="${i}" aria-label="${n + 1}. görseli büyüt">${thumb(i)}</button>`).join('')}</div>` : ''}</div></div>`;
/* Talep elde kumaşla, linkle ya da sözlü gelebilir */
const GELIS = ['Kumaş', 'Link', 'Sözlü'], gelis = o => o.gelis || 'Kumaş';
function linkUrl(v) { // paylaşım metninin içinden bağlantıyı bulur; yalnızca http/https açılır
  const m = String(v || '').match(/https?:\/\/[^\s<>"']+/i) || String(v || '').trim().match(/^(?:[\w-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i);
  if (!m) return ''; try { return new URL(/^https?:/i.test(m[0]) ? m[0] : 'https://' + m[0]).href; } catch { return ''; }
}
const linkAd = v => { const u = linkUrl(v); return u ? new URL(u).hostname.replace(/^www\./, '') : ''; };
const gelisSec = (o, scope) => `<div class="ikili gelis" role="radiogroup" aria-label="${o.kind === 'talep' ? 'Talep nasıl geldi?' : 'Kumaş mı, link mi?'}">${GELIS.slice(0, o.kind === 'talep' ? 3 : 2).map(v => `<label><input type="radio" name="${scope}-gelis" data-f="gelis" value="${v}" ${gelis(o) === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>`;
function talepKaynak(o, ad) {
  const g = gelis(o); if (g === 'Kumaş') return serit(o.photos, ad);
  const u = linkUrl(o.link), ek = serit(o.photos, '').replace('<span></span>', '').replace('f gorsel', 'ek');
  return `<div class="f gorsel ${g === 'Link' ? 'link' : 'sozlu'}"><span>${g === 'Link' ? (o.kind === 'talep' ? 'Talep linki' : 'Kumaş linki') : 'Sözlü talep'}</span>${g === 'Link'
    ? `<div class="ust"><input data-f="link" value="${h(o.link)}" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Linki buraya yapıştırın" aria-label="Link"><a class="btn ac" target="_blank" rel="noopener noreferrer" ${u ? `href="${h(u)}"` : 'hidden'}>Aç</a></div>`
    : `<textarea data-f="sozlu" ${klavye('sozlu')} placeholder="Ne istendiğini yazın" aria-label="Sözlü talep">${h(o.sozlu)}</textarea>`}${ek}</div>`;
}
/* Yeni ve Sunduğum: satır satır düzen */
const sec = (o, f, ad, opts, cok) => `<div class="sat" role="${cok ? 'group' : 'radiogroup'}" aria-label="${ad}"><span>${ad}</span><div class="sec${cok ? ' cok' : ''}">${opts.map(v =>
  `<label><input type="${cok ? 'checkbox' : 'radio'}" name="d-${f}" data-f="${f}" value="${v}" ${(cok ? tipler(o).includes(v) : (f === 'gelis' ? gelis(o) : o[f]) === v) ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>`;
const satir = (o, f, ad, { list = f, ph = 'Yazın' } = {}) => `<label class="sat"><span>${ad}</span><input data-f="${f}" ${klavye(f)} value="${h(o[f])}" placeholder="${ph}" autocomplete="off" list="dl-${list}"></label>`;
const tarihSatir = (o, ad) => `<label class="sat"><span>${ad}</span><input type="date" data-f="date" value="${h(o.date || today())}"></label>`;
const acikSatir = o => `<label class="sat acik"><span>Açıklama <small>(isteğe bağlı)</small></span><textarea data-f="aciklama" ${klavye('aciklama')}>${h(o.aciklama)}</textarea></label>`;
const ISTEGE = { ph: 'İsteğe bağlı' };
function vYeni() {
  dayShown = today(); const d = simdiki(), t = d.kind === 'talep';
  return `<header class="tepe"><h1>${t ? 'Yeni talep' : 'Sunduğum kumaş'}</h1></header>
  <form id="yeni" class="satirli" data-scope="draft" novalidate><div class="grup foto-kart">${talepKaynak(d)}</div>
  ${t ? `<h2>Talep</h2><div class="grup">${sec(d, 'gelis', 'Talep şekli', GELIS)}${satir(d, 'talepEden', 'Talep eden kişi')}${satir(d, 'marka', 'Marka Adı')}${tarihSatir(d, 'Talep tarihi')}</div>
  <h2>Ne isteniyor? <small>(birden fazla seçilebilir)</small></h2><div class="grup">${sec(d, 'tip', 'Tip', TIP, true)}${acikSatir(d)}</div>`
  : `<h2>Kaynak</h2><div class="grup">${sec(d, 'gelis', 'Şekil', GELIS.slice(0, 2))}${sec(d, 'kaynak', 'Nerede', ['Rakip marka', KENDI, ...(d.kaynak === 'Piyasa' ? ['Piyasa'] : [])])}${d.kaynak === 'Rakip marka' ? satir(d, 'rakip', 'Rakip marka adı') : satir(d, 'rakip', d.kaynak === KENDI ? 'Rakip marka adı' : 'Yer / firma', ISTEGE)}</div>
  <h2>Sunum</h2><div class="grup">${satir(d, 'marka', 'Marka Adı', ISTEGE)}${satir(d, 'kime', 'Kime sundum', { list: 'talepEden', ...ISTEGE })}${tarihSatir(d, 'Tarih')}${acikSatir(d)}</div>`}
  <div id="hata" class="err" role="alert"></div>
  <button class="btn pri full">Kaydet ve kod oluştur</button></form>`;
}
const sade = s => fold(s).replace(/[^a-z0-9]/g, ''); // kod tiresiz ya da küçük harfle de aranabilsin
function filtered() {
  const q = fold(L.q).trim(), qk = sade(q);
  return recs.filter(r => r.kind === L.kind && (!L.ay || r.date.startsWith(L.ay)) && (L.durum === 'uretim' ? uretimde(r) : L.kind !== 'talep' || !L.durum || r.durum === L.durum) &&
    (!q || (qk && sade(r.code).includes(qk)) || fold([r.code, r.marka, r.talepEden, r.kime, r.tedarikci, r.aciklama, r.link, r.sozlu, r.model, r.kaynak, r.rakip, r.tip, ...(r.getirilen || []).flatMap(g => [g.tedarikci, g.aciklama])].join(' ')).includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}
const COP = '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>';
function card(r) {
  const t = r.kind === 'talep', g = gelis(r), ilk = recPhotos(r)[0], mdl = (r.model || '').trim(), gun = trDate(r.date).replace(/\.20(\d\d)$/, '.$1');
  const kucuk = ilk || g === 'Kumaş' ? thumb(ilk) : `<span class="simge">${ikon(g === 'Link' ? '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>' : '<path d="M4 5h16v11H10l-4 4v-4H4z"/><path d="M8 9h8M8 12h5"/>')}</span>`;
  return `<article class="kayit"><a href="#k/${r.id}">${kucuk}<div><div class="ilk"><b>${h(t ? r.marka : kaynakAd(r))}</b>${t ? `<span class="st" data-s="${r.durum}">${DURUM[r.durum]}</span>` : ''}</div>
  <small><span class="code">${h(r.code)}</span>${h([...(t ? [r.talepEden] : [r.kime, r.marka]), gun].filter(Boolean).join(', '))}</small>${uretimde(r) ? `<small class="uretim">Üretime döndü${mdl ? `: ${h(mdl)}` : ''}</small>` : mdl ? `<small>Model: ${h(mdl)}</small>` : ''}</div></a>
  <button class="cop" data-delrec="${r.id}" aria-label="${h(r.code)} kaydını sil">${ikon(COP)}</button></article>`;
}
function listBody() {
  const x = filtered();
  $('#xls').textContent = `Excel (${x.length})`; $('#xls').disabled = !x.length;
  $('#cards').innerHTML = x.map(card).join('') || `<p class="empty">${recs.some(r => r.kind === L.kind) ? 'Bu filtreye uyan kayıt yok.' : `Henüz kayıt yok. "${L.kind === 'talep' ? 'Yeni' : 'Sunduğum'}" sekmesinden ilk kaydı ekleyin.`}</p>`;
  hydrate();
}
function vListe() {
  const top = k => recs.filter(r => r.kind === k).length;
  const t = L.kind === 'talep';
  const since = lastBackup || Math.min(...recs.map(r => r.createdAt));
  return `${recs.length && Date.now() - since > 14 * 864e5 ? '<p class="note">Son yedeğin üzerinden 14 günden fazla geçti. <a href="#veri">Yedek al</a></p>' : ''}
  <div class="ust-sira"><div class="seg"><button data-lkind="talep" aria-pressed="${t}">Talepler (${top('talep')})</button><button data-lkind="sunum" aria-pressed="${!t}">Sunduğum (${top('sunum')})</button></div><button class="btn" id="xls" aria-label="Excel'e aktar">Excel</button></div>
  <div class="suz">${yilAy(L.ay, 'l', 2)}<select id="ldurum" aria-label="Durum"><option value="">Durum</option>${Object.entries({ ...(t && { devam: 'Devam eden', tamam: 'Tamamlanan', iptal: 'İptal' }), uretim: 'Üretime dönen' }).map(([k, v]) => `<option value="${k}" ${L.durum === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
  <div class="suz"><input id="ara" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" aria-label="Ara" placeholder="Kod, marka, kişi, tedarikçi ara" value="${h(L.q)}"><button class="btn" id="ltumu">Tümü</button></div>
  <div id="cards"></div>`;
}
const ikon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const CINS = ['Kartela', 'Metraj', 'Numune topu'];
// Üretime dönüş ayrı işaretlenir; model adı yazılmış olması üretime döndüğü anlamına gelmez
const uretimde = r => r.uretim === 'Evet';
const model = r => `<div class="row"><div class="f"><span>Üretime döndü mü?</span><div class="ikili" role="radiogroup" aria-label="Üretime döndü mü?" style="margin:0">${['Hayır', 'Evet'].map(v => `<label><input type="radio" name="uretim" data-f="uretim" value="${v}" ${(r.uretim || 'Hayır') === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>${uretimde(r) || (r.model || '').trim() ? text(r, 'model', 'Model adı', { list: 'model', opt: 1 }) : ''}</div>`;
const yeniGet = r => ({ id: uid(), cins: tipler(r)[0] || 'Kartela', tedarikci: '', aciklama: '', date: today(), photos: [] });
const getDolu = g => g.tedarikci.trim() || g.aciklama.trim() || g.photos.length; // boş kutular sayılmaz ve aktarılmaz
const tedarikciKart = (r, g) => `<section class="card ted" data-scope="get:${r.id}:${g.id}">
  <div class="ust"><input data-f="tedarikci" ${klavye('tedarikci')} value="${h(g.tedarikci)}" placeholder="Tedarikçi ismi" aria-label="Tedarikçi ismi" autocomplete="off" list="dl-tedarikci"><button class="btn del" data-delget="${g.id}" aria-label="Tedarikçiyi sil">${ikon('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div>
  <div class="photos">${g.photos.map((i, n) => `<button type="button" data-view="${i}" aria-label="${n + 1}. görseli büyüt">${thumb(i)}</button>`).join('')}
  <button type="button" class="kare" data-pick="cam">${ikon('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>')}Çek</button><button type="button" class="kare" data-pick="gal">${ikon('<path d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5"/>')}Arşiv</button></div>
  <div class="ikili" role="radiogroup" aria-label="Ne getirdim?">${[...CINS, ...(g.cins && !CINS.includes(g.cins) ? [g.cins] : [])].map(v => `<label><input type="radio" name="${g.id}" data-f="cins" value="${v}" ${g.cins === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>
  <input data-f="aciklama" ${klavye('aciklama')} value="${h(g.aciklama)}" placeholder="Not" aria-label="Not" autocomplete="off"></section>`;
const tedAd = r => [...new Set(r.getirilen.map(g => g.tedarikci.trim()).filter(Boolean))].join(', ');
// eski sürümde kaydın sonuna yazılan tedarikçiyi getirilenler listesine taşır
async function eskiTedarikci() {
  recs.forEach(r => { r.getirilen ||= []; });
  const d = recs.filter(r => r.tedarikci);
  d.forEach(r => { if (!r.getirilen.some(g => fold(g.tedarikci).trim() === fold(r.tedarikci).trim())) r.getirilen.push({ id: uid(), cins: '', tedarikci: r.tedarikci, aciklama: '', date: r.date, photos: [] }); r.tedarikci = ''; });
  if (d.length) await write('records', st => d.forEach(r => st.put(r)));
}
function vKayit(r) {
  const t = r.kind === 'talep';
  if (!r.getirilen.length) r.getirilen.push(yeniGet(r)); // ilk kutu hazır gelir, bilgi girilince kaydedilir
  return `<div class="head"><button class="btn" data-geri>Geri</button><span class="code">${h(r.code)}</span></div>
  <div data-scope="rec:${r.id}">${gelisSec(r, 'r') + talepKaynak(r)}
  ${t ? quick(r) + `<div style="margin-top:14px">${model(r)}</div>` + '<h2>Talep bilgileri</h2>' + talepFields(r, 'r') : model(r) + sunumFields(r, 'r')}</div>
  <h2>${t ? 'Getirdiğim' : 'Sunduğum'} kumaş ve kartelalar</h2><div class="cards" style="margin-top:0">${r.getirilen.map(g => tedarikciKart(r, g)).join('')}</div>
  <button class="btn full" data-addget style="margin:10px 0 20px">+ Tedarikçi ekle</button>
  <div data-scope="rec:${r.id}">${aciklama(r)}</div>
  <div class="altbar"><button class="btn del" data-delrec="${r.id}">Kaydı sil</button><button class="btn pri" data-okrec>Kaydet</button></div>`;
}
const isFields = o => text(o, 'detay', 'Aksiyon Detay', { area: 1 }) + photos(o.photos, 'Görsel ekle');
// ay: '2026-12' tek ay, '2026' o yılın tüm ayları, '' tüm kayıtlar
const tekAy = () => ay.length === 7, donem = () => tekAy() ? ayAd(ay) : ay ? `${ay} tüm aylar` : 'Tümü';
const ayIsler = () => jobs.filter(j => j.date.startsWith(ay)).sort((a, b) => a.date.slice(0, 7).localeCompare(b.date.slice(0, 7)) || a.createdAt - b.createdAt);
const ayTarih = m => m === today().slice(0, 7) ? today() : m + '-01';
const dolu = i => i.detay.trim() || i.photos.length;
function yilAy(v, pre, hepsi) {
  const y = +today().slice(0, 4), ys = new Set([...jobs.map(j => j.date.slice(0, 4)), ...recs.map(r => r.date.slice(0, 4)), v.slice(0, 4)].filter(Boolean));
  for (let i = y - 5; i <= y + 1; i++) ys.add(String(i));
  if (hepsi === 2) return `<select id="${pre}yil" aria-label="Yıl"><option value="">Yıl</option>${[...ys].sort().reverse().map(a => `<option ${a === v.slice(0, 4) ? 'selected' : ''}>${a}</option>`).join('')}</select><select id="${pre}ay" aria-label="Ay"><option value="">Ay</option>${AYLAR.map((a, i) => `<option value="${p2(i + 1)}" ${p2(i + 1) === v.slice(5, 7) ? 'selected' : ''}>${a}</option>`).join('')}</select>`;
  return `<div class="row"><label class="f">${hepsi ? '' : '<span>Yıl</span>'}<select id="${pre}yil" aria-label="Yıl">${v ? '' : '<option value="" selected>Yıl (tümü)</option>'}${[...ys].sort().reverse().map(a => `<option ${a === v.slice(0, 4) ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
  <label class="f">${hepsi ? '' : '<span>Ay</span>'}<select id="${pre}ay" aria-label="Ay">${hepsi ? '<option value="">Ay (tümü)</option>' : ''}${AYLAR.map((a, i) => `<option value="${p2(i + 1)}" ${p2(i + 1) === v.slice(5, 7) ? 'selected' : ''}>${a}</option>`).join('')}</select></label>${hepsi ? `<button type="button" class="btn tumu" id="${pre}tumu" aria-pressed="${!v}">Tümü</button>` : ''}</div>`;
}
// eski sürümdeki "Ne yaptım" başlığını Aksiyon Detay'ın başına taşır
function birlestir(o) { if (!('baslik' in o)) return false; o.detay = [o.baslik, o.detay].map(x => (x || '').trim()).filter(Boolean).join('\n'); delete o.baslik; return true; }
async function eskiIsler() { const d = jobs.filter(birlestir); if (d.length) await write('jobs', st => d.forEach(j => st.put(j))); }
const isCard = j => `<article class="card job"><div class="head" style="margin:0 0 4px"><span class="mut">${ayAd(j.date)}</span><a class="btn" href="#i/${j.id}">Düzenle</a></div><p>${h(j.detay)}</p>${j.photos.length ? `<div class="photos" style="margin:10px 0 0">${j.photos.map((i, n) => `<button type="button" data-look="${i}" aria-label="${n + 1}. görseli büyüt">${thumb(i)}</button>`).join('')}</div>` : ''}</article>`;
function vIsler() {
  const x = ayIsler(), n = draftIs.items.length; dayShown = today();
  return `<div class="head"><h1>İyi iş örnekleri</h1><button class="btn" id="isxls" aria-label="İyi işleri Excel'e aktar" ${x.length ? '' : 'disabled'}>Excel (${x.length})</button></div>${yilAy(ay, 'is', 1)}
  ${tekAy() ? `<h2 style="margin-top:8px">Yeni iyi iş ekle</h2><form id="isform" novalidate>
  <div class="cards">${draftIs.items.map(o => `<section class="card" data-scope="madde:${o.id}">${isFields(o)}${n > 1 ? `<button type="button" class="btn del full" data-delmadde="${o.id}">Bu aksiyonu çıkar</button>` : ''}</section>`).join('')}</div>
  <button type="button" class="btn full" data-addmadde style="margin:12px 0">+ Bir aksiyon daha ekle</button>
  <div id="hata" class="err" style="margin:0 0 10px" role="alert"></div><button class="btn pri full">${ayAd(ay)} ayına kaydet</button></form>` : '<p class="mut">Yeni aksiyon eklemek için yıl ve ay seçin.</p>'}
  ${x.length ? `<h2>Kaydettiklerim</h2><button class="btn full" id="kopya">Özeti kopyala</button>
  <div class="cards">${x.map(isCard).join('')}</div>` : tekAy() ? '' : '<p class="empty">Henüz kayıt yok.</p>'}`;
}
const vIs = j => `<div class="head"><button class="btn" data-geri>Geri</button></div><h1>İyi işi düzenle</h1>${yilAy(j.date, 'j', 0)}<div data-scope="job:${j.id}">${isFields(j)}</div><button class="btn pri full" data-okjob>Kaydet</button><button class="btn del full" data-deljob style="margin-top:10px">Kaydı sil</button>`;
const vVeri = () => `<h1>Yedek ve aktarım</h1>
  <p>Kayıtlar ve görseller yalnızca bu telefonda durur. Telefon değişirse ya da tarayıcı verileri silinirse yedek dosyasından geri yüklenir.</p>
  <p class="mut">${recs.length} kumaş kaydı, ${jobs.length} iyi iş. ${lastBackup ? `Son yedek: ${new Date(lastBackup).toLocaleDateString('tr-TR')}` : 'Henüz yedek alınmadı.'}</p>
  <button class="btn pri full" id="yedek">Yedek al</button>
  <button class="btn full" id="yukle" style="margin-top:10px">Yedekten geri yükle</button>
  <p class="mut" style="margin-top:8px">Geri yükleme mevcut kayıtları silmez, üzerine ekler. Aynı kayıt iki yerde varsa en son değiştirilen kalır.</p>
  <h2>Excel</h2><button class="btn full" id="xlsall" ${recs.length || jobs.length ? '' : 'disabled'}>Tüm kayıtları Excel'e aktar</button>
  <h2>Uygulama</h2><button class="btn full" id="yenile">Yenile</button>
  <p class="mut" style="margin-top:8px">Sürüm ${SURUM}. Yenile, uygulamanın güncel sürümünü yükler. Kayıtlarınıza dokunmaz.</p>`;

function hydrate() { document.querySelectorAll('img[data-ph]').forEach(i => { if (thumbs.has(i.dataset.ph)) i.src = thumbs.get(i.dataset.ph); else lazy.observe(i); }); }
function lists() {
  const g = recs.flatMap(r => r.getirilen || []), set = { talepEden: recs.map(r => r.talepEden || r.kime), marka: recs.map(r => r.marka), model: recs.map(r => r.model), rakip: recs.filter(r => r.kaynak !== 'Piyasa').map(r => r.rakip), tedarikci: [...recs, ...g].map(r => r.tedarikci) };
  for (const k in set) $('#dl-' + k).innerHTML = [...new Set(set[k].filter(Boolean).map(s => yazim(k, s.trim())))].sort((a, b) => a.localeCompare(b, 'tr')).map(v => `<option value="${h(v)}">`).join('');
}
let depth = 0;
function render(top) {
  const [r, id] = (location.hash.slice(1) || 'yeni').split('/'); let tab = r, y = scrollY;
  if (r === 'k') { const x = recs.find(k => k.id === id); if (!x) return location.replace('#liste'); app.innerHTML = vKayit(x); tab = 'liste'; }
  else if (r === 'i') { const x = jobs.find(k => k.id === id); if (!x) return location.replace('#isler'); app.innerHTML = vIs(x); tab = 'isler'; }
  else if (r === 'liste') { app.innerHTML = vListe(); listBody(); }
  else if (r === 'isler') app.innerHTML = vIsler();
  else if (r === 'veri') app.innerHTML = vVeri();
  else { app.innerHTML = vYeni(); tab = r === 'sundugum' ? r : 'yeni'; }
  document.querySelectorAll('meta[name=theme-color]').forEach((m, n) => { m.content = app.querySelector('.tepe') ? ['#2a3d66', '#1f2d4d'][n] : ['#f3f4f6', '#1b2333'][n]; });
  app.className = r === 'liste' ? 'liste' : r === 'k' ? 'detay' : tab === 'yeni' || tab === 'sundugum' ? 'giris' : '';
  document.querySelectorAll('#nav a').forEach(a => a.hash === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  lists(); hydrate(); scrollTo(0, top ? 0 : y);
}
const pos = {};
let cur = location.hash;
addEventListener('scroll', () => { pos[location.hash] = scrollY; }, { passive: true });
addEventListener('hashchange', () => {
  depth++; const back = /^#[ki]\//.test(cur) && !/^#[ki]\//.test(location.hash) ? pos[location.hash] || 0 : 0;
  cur = location.hash; ['#dlg', '#viewer'].forEach(s => $(s).open && $(s).close()); render(true); scrollTo(0, back);
});

/* ---------- Veri bağlama ---------- */
function resolve(el) {
  const s = el.closest('[data-scope]')?.dataset.scope; if (!s) return;
  const [k, id, gid] = s.split(':');
  if (k === 'draft') { const o = simdiki(); return { o, save: () => saveDraft(o) }; }
  if (k === 'draftIs') return { o: draftIs, save: saveDraftIs };
  if (k === 'madde') return { o: draftIs.items.find(i => i.id === id), save: saveDraftIs };
  if (k === 'job') { const o = jobs.find(j => j.id === id); return { o, save: () => saveJob(o), job: 1 }; }
  const r = recs.find(x => x.id === id);
  return { o: k === 'get' ? r.getirilen.find(g => g.id === gid) : r, save: () => saveRec(r), rec: r };
}
app.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'ara') { L.q = t.value; return listBody(); }
  const f = t.dataset.f, x = f && resolve(t); if (!x) return;
  if (f === 'date' && !t.value) return; // ana tarih boş bırakılamaz
  if (f === 'detay' && !t.value.trim() && x.job) return;
  if (YAZIM[f] && !e.isComposing) duzelt(t); // klavye kelimeyi tamamlarken karışma, bitince düzelt
  if (f === 'tip') { // birden fazla seçilebilir; kayıtlı talepte en az biri seçili kalır
    const g = t.closest('.sec,.chips'), sel = () => [...g.querySelectorAll(':checked')].map(i => i.value).join(', ');
    if (!sel() && x.o.code) { t.checked = true; toast('En az bir tip seçili kalmalı'); }
    x.o.tip = sel(); g.querySelectorAll('.bad').forEach(i => i.classList.remove('bad')); return x.save();
  }
  x.o[f] = yazim(f, t.value); t.classList.remove('bad'); x.save();
  if (f === 'durum') t.dataset.s = t.value;
  if (f === 'kaynak' || f === 'durum' || f === 'gelis' || f === 'uretim') render();
  if (f === 'link') { const a = t.nextElementSibling, u = linkUrl(t.value); a.hidden = !u; if (u) a.href = u; else a.removeAttribute('href'); }
});
for (const olay of ['compositionend', 'focusout']) app.addEventListener(olay, e => { if (YAZIM[e.target.dataset?.f]) duzelt(e.target); });
app.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'ldurum') { L.durum = t.value; return listBody(); }
  if (/^(is|l)(yil|ay)$/.test(t.id)) {
    const p = t.id.startsWith('is') ? 'is' : 'l', m = $(`#${p}ay`).value, y = $(`#${p}yil`).value || (m && today().slice(0, 4)), v = y + (m && '-' + m);
    if (p === 'is') ay = v; else L.ay = v; return render();
  }
  if (t.id === 'jyil' || t.id === 'jay') { const j = jobs.find(x => x.id === location.hash.split('/')[1]), m = $('#jyil').value + '-' + $('#jay').value; if (!j.date.startsWith(m)) { j.date = ayTarih(m); saveJob(j); } return; }
  if (t.dataset.f === 'date' && !t.value) { t.value = resolve(t).o.date || today(); toast('Tarih boş bırakılamaz'); }
  if (t.dataset.f === 'durum' || t.dataset.f === 'karsilanma') toast('Kaydedildi');
});
function pick(cam, done) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*';
  if (cam) i.capture = 'environment'; else i.multiple = true;
  i.style.display = 'none'; document.body.append(i);
  i.onchange = () => { done([...i.files]); i.remove(); }; i.oncancel = () => i.remove(); i.click();
}
app.addEventListener('keydown', e => { // tam kod yazılıp Ara'ya basılınca kumaşı aç
  if (e.target.id !== 'ara' || e.key !== 'Enter') return; e.preventDefault();
  const k = sade(L.q), x = k && recs.find(r => sade(r.code) === k), f = filtered();
  if (x || f.length === 1) location.hash = '#k/' + (x || f[0]).id; else e.target.blur();
});
app.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  const btn = f.querySelector('.btn.pri'); if (btn.disabled) return;
  if (f.id === 'isform') return isKaydet(f, btn);
  const o = simdiki(), need = [...(gelis(o) === 'Link' ? [['link', 'Link']] : gelis(o) === 'Sözlü' ? [['sozlu', 'Sözlü talep']] : []), ...(o.kind === 'talep' ? [['talepEden', 'Talep eden kişi'], ['marka', 'Marka Adı'], ['tip', 'Talep tipi']] : o.kaynak === 'Rakip marka' ? [['rakip', 'Rakip marka adı']] : [])];
  const miss = need.filter(([k]) => !String(o[k] || '').trim());
  if (miss.length) {
    $('#hata').textContent = `Eksik bilgi: ${miss.map(m => m[1]).join(', ')}`;
    miss.forEach(([k]) => f.querySelector(`[data-f="${k}"]:not([type=radio])`)?.classList.add('bad'));
    f.querySelector(`[data-f="${miss[0][0]}"]`).focus(); return;
  }
  if (gelis(o) === 'Link' && !linkUrl(o.link)) {
    $('#hata').textContent = 'Bu bir link gibi görünmüyor, adresi kontrol edin.'; const i = f.querySelector('[data-f=link]'); i.classList.add('bad'); i.focus(); return;
  }
  btn.disabled = true; const now = Date.now();
  try {
    const r = { id: uid(), kind: o.kind, createdAt: now, updatedAt: now, date: o.date || today(), photos: o.photos, marka: (o.marka || '').trim(), tedarikci: '', aciklama: o.aciklama || '' };
    Object.assign(r, o.kind === 'talep' ? { talepEden: o.talepEden.trim(), gelis: gelis(o), link: gelis(o) === 'Link' ? o.link.trim() : '', sozlu: gelis(o) === 'Sözlü' ? o.sozlu.trim() : '', tip: o.tip, durum: 'devam', karsilanma: '', getirilen: [] } : { kaynak: o.kaynak, rakip: (o.rakip || '').trim(), kime: (o.kime || '').trim(), getirilen: [], gelis: gelis(o), link: gelis(o) === 'Link' ? o.link.trim() : '' });
    await addRecord(r); recs.push(r); drafts[o.kind] = newDraft(o.kind); await saveDraft(drafts[o.kind]); render(true);
    navigator.storage?.persist?.();
    const d = dialog(`<h2>Kayıt oluşturuldu</h2><p>${r.gelis !== 'Kumaş' ? 'Kaydın kodu:' : 'Kumaşın üzerine bu kodu yazın:'}</p><div class="big">${r.code}</div><button class="btn pri full" data-ok>Tamam</button><a class="btn full" href="#k/${r.id}">Kaydı aç</a>`);
    d.querySelector('[data-ok]').onclick = () => d.close();
  } catch (err) { btn.disabled = false; toast('Kaydedilemedi, tekrar deneyin'); console.error(err); }
});
async function isKaydet(f, btn) {
  const list = draftIs.items.filter(dolu), eksik = list.length ? list.find(i => !i.detay.trim()) : draftIs.items[0];
  if (eksik) {
    $('#hata').textContent = 'Aksiyon Detay alanını doldurun.';
    const i = f.querySelector(`[data-scope="madde:${eksik.id}"] [data-f=detay]`); i.classList.add('bad'); i.focus(); return;
  }
  btn.disabled = true; const now = Date.now(), date = ayTarih(ay);
  const yeni = list.map((i, n) => ({ id: i.id, createdAt: now + n, updatedAt: now, detay: i.detay.trim(), date, photos: i.photos }));
  try {
    await write('jobs', st => yeni.forEach(j => st.put(j)));
    jobs.push(...yeni); draftIs = newDraftIs();
    await saveDraftIs(); render(); toast(`${ayAd(date.slice(0, 7))} ayına kaydedildi`); navigator.storage?.persist?.();
  } catch (err) { btn.disabled = false; console.error(err); }
}
app.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  const recId = location.hash.split('/')[1];
  if (d.lkind) { L.kind = d.lkind; render(); }
  else if (d.pick) {
    const x = resolve(b);
    pick(d.pick === 'cam', async files => {
      if (!files.length) return; toast('Görsel ekleniyor…'); let bad = 0;
      for (const f of files) { try { x.o.photos.push(await addPhoto(f)); await x.save(); } catch (err) { bad++; console.error(err); } }
      render(); toast(bad ? `${bad} görsel eklenemedi` : 'Görsel eklendi');
    });
  }
  else if (d.view) view(d.view, resolve(b));
  else if ('geri' in d) { if (depth) history.back(); else location.hash = location.hash.startsWith('#i') ? '#isler' : '#liste'; }
  else if ('addget' in d) { const r = recs.find(x => x.id === recId); if (getDolu(r.getirilen.at(-1))) r.getirilen.push(yeniGet(r)); await saveRec(r); render(); const k = app.querySelector('.ted:last-child'); k.scrollIntoView({ block: 'center' }); k.querySelector('input').focus({ preventScroll: true }); }
  else if (d.delget) { const r = recs.find(x => x.id === recId), g = r.getirilen.find(x => x.id === d.delget); if (!(g.tedarikci || g.aciklama || g.photos.length) || await ask(`${g.tedarikci || 'Bu tedarikçi'} silinsin mi?`, 'Bilgileri ve görselleri kalıcı olarak silinir.')) { r.getirilen = r.getirilen.filter(x => x !== g); await saveRec(r); await dropPhotos(g.photos); render(); } }
  else if (d.delrec) { const r = recs.find(x => x.id === d.delrec); if (await ask(`${r.code} silinsin mi?`, 'Kayıt ve tüm görselleri kalıcı olarak silinir.')) { await del('records', r.id); recs = recs.filter(x => x !== r); await dropPhotos(recPhotos(r)); if (recId) location.replace('#liste'); else render(); toast('Kayıt silindi'); } }
  else if ('okrec' in d) {
    await saveRec(recs.find(x => x.id === recId));
    if (depth) history.back(); else location.hash = '#liste'; toast('Kaydedildi');
  }
  else if ('deljob' in d) { const j = jobs.find(x => x.id === recId); if (await ask('Bu iyi iş silinsin mi?', 'Kayıt ve görselleri kalıcı olarak silinir.')) { await del('jobs', j.id); jobs = jobs.filter(x => x !== j); await dropPhotos(j.photos); location.replace('#isler'); toast('Kayıt silindi'); } }
  else if (b.id === 'istumu') { ay = ''; render(); }
  else if (b.id === 'ltumu') { L.ay = L.durum = L.q = ''; render(); }
  else if (d.look) view(d.look);
  else if ('addmadde' in d) { const i = newItem(); draftIs.items.push(i); await saveDraftIs(); render(); const s = app.querySelector(`[data-scope="madde:${i.id}"]`); s.scrollIntoView({ block: 'start' }); s.querySelector('textarea').focus({ preventScroll: true }); }
  else if (d.delmadde) { const i = draftIs.items.find(x => x.id === d.delmadde); if (dolu(i) && !await ask('Bu aksiyon çıkarılsın mı?', 'Yazdıklarınız ve görselleri silinir.')) return; draftIs.items = draftIs.items.filter(x => x !== i); await saveDraftIs(); await dropPhotos(i.photos); render(); }
  else if ('okjob' in d) {
    const j = jobs.find(x => x.id === recId), i = app.querySelector('[data-f=detay]');
    if (!i.value.trim()) { i.classList.add('bad'); i.focus(); return toast('Aksiyon Detay boş bırakılamaz'); }
    await saveJob(j); ay = j.date.slice(0, ay.length); if (depth) history.back(); else location.hash = '#isler'; toast('Kaydedildi');
  }
  else if (b.id === 'kopya') {
    const s = `${donem()}: İyi iş örnekleri\n\n${ayIsler().map((j, i) => `${i + 1}. ${tekAy() ? '' : `(${ayAd(j.date)}) `}${j.detay}`).join('\n\n')}`;
    try { await navigator.clipboard.writeText(s); toast('Özet kopyalandı'); } catch { dialog(`<h2>Özet</h2><textarea style="height:50vh" readonly>${h(s)}</textarea>`); }
  }
  else if (b.id === 'xls') { const x = filtered(); busy(b, () => excel(L.kind === 'talep' ? { talep: x } : { sunum: x }, L.kind === 'talep' ? 'kumas-talepleri' : 'sundugum-kumaslar')); }
  else if (b.id === 'isxls') busy(b, () => excel({ is: ayIsler() }, ay ? `iyi-isler-${ay}` : 'iyi-isler-tumu'));
  else if (b.id === 'xlsall') { const s = (a, c) => a.date.localeCompare(c.date) || a.createdAt - c.createdAt; busy(b, () => excel({ talep: recs.filter(r => r.kind === 'talep').sort(s), sunum: recs.filter(r => r.kind === 'sunum').sort(s), is: [...jobs].sort(s) }, 'kumas-tum-kayitlar')); }
  else if (b.id === 'yenile') busy(b, yenile);
  else if (b.id === 'yedek') busy(b, yedek);
  else if (b.id === 'yukle') { const i = document.createElement('input'); i.type = 'file'; i.style.display = 'none'; document.body.append(i); i.onchange = () => { busy(b, () => yukle(i.files[0])); i.remove(); }; i.click(); }
});
async function busy(b, fn) {
  const t = b.textContent; b.disabled = true; b.textContent = 'Hazırlanıyor…';
  try { await fn(); } catch (e) { console.error(e); toast(e.userMsg || 'İşlem tamamlanamadı, tekrar deneyin'); } finally { b.disabled = false; b.textContent = t; }
}
async function view(id, x) {
  const p = await get('photos', id); if (!p) return toast('Görsel bulunamadı');
  const u = URL.createObjectURL(p.full), v = $('#viewer');
  v.innerHTML = `<img src="${u}" alt="Araştırılan kumaş görseli"><div class="row">${x ? '<button class="btn del">Görseli sil</button>' : ''}<button class="btn" autofocus>Kapat</button></div>`;
  const bd = v.querySelector('.del'), bk = v.querySelector('[autofocus]'); bk.onclick = () => v.close();
  if (bd) bd.onclick = async () => { if (!await ask('Görsel silinsin mi?', 'Bu işlem geri alınamaz.')) return; x.o.photos = x.o.photos.filter(i => i !== id); await x.save(); await dropPhotos([id]); v.close(); render(); };
  v.addEventListener('close', () => URL.revokeObjectURL(u), { once: true }); v.showModal();
}

/* ---------- Dosya verme ---------- */
function giveFile(blob, name, done) {
  const file = new File([blob], name, { type: blob.type }), can = navigator.canShare?.({ files: [file] });
  const d = dialog(`<h2>Dosya hazır</h2><p class="mut">${h(name)}</p>${can ? '<button class="btn pri full" data-s>Paylaş / Dosyalara kaydet</button>' : ''}<button class="btn ${can ? '' : 'pri'} full" data-d>İndir</button><button class="btn full" data-k>Kapat</button>`);
  if (can) d.querySelector('[data-s]').onclick = async () => { try { await navigator.share({ files: [file] }); done?.(); d.close(); } catch (e) { if (e.name !== 'AbortError') toast('Paylaşılamadı, İndir seçeneğini deneyin'); } };
  d.querySelector('[data-d]').onclick = () => { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4); done?.(); d.close(); };
  d.querySelector('[data-k]').onclick = () => d.close();
}
const b64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });

/* ---------- Excel ---------- */
const loadXl = () => window.ExcelJS ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'exceljs.min.js'; s.onload = ok; s.onerror = () => { s.remove(); no(Object.assign(Error('exceljs'), { userMsg: 'Excel bileşeni yüklenemedi, internete bağlanıp tekrar deneyin' })); }; document.head.append(s); });
const xd = s => s ? new Date(s + 'T00:00:00Z') : null;
const linkHucre = r => gelis(r) !== 'Link' ? '' : linkUrl(r.link) ? { text: linkUrl(r.link), hyperlink: linkUrl(r.link) } : r.link;
async function excel(data, name) {
  await loadXl(); const wb = new ExcelJS.Workbook();
  async function sheet(title, cols, rows) { // cols: [başlık, genişlik, değer]; row.photos görseller en sona yan yana
    const ws = wb.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    const n = Math.max(0, ...rows.map(r => r.photos.length));
    ws.columns = [...cols.map(c => ({ header: c[0], width: c[1] })), ...Array.from({ length: n }, (_, i) => ({ header: `Görsel ${i + 1}`, width: 17 }))];
    const hd = ws.getRow(1); hd.height = 24; hd.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F4676' } }; c.alignment = { vertical: 'middle' }; });
    for (const [i, r] of rows.entries()) {
      const row = ws.addRow(cols.map(c => c[2](r) ?? '')); if (r.photos.length) row.height = 88;
      row.eachCell({ includeEmpty: true }, c => { c.alignment = { vertical: 'middle', wrapText: true }; if (c.value instanceof Date) { c.numFmt = 'dd.mm.yyyy'; c.alignment.horizontal = 'left'; } if (c.value?.hyperlink) c.font = { color: { argb: 'FF0563C1' }, underline: true }; });
      for (const [k, id] of r.photos.entries()) {
        const p = await get('photos', id); if (!p) continue;
        const bmp = await createImageBitmap(p.thumb), s = 108 / Math.max(bmp.width, bmp.height);
        ws.addImage(wb.addImage({ base64: await b64(p.thumb), extension: 'jpeg' }), { tl: { col: cols.length + k + .05, row: i + 1.05 }, ext: { width: bmp.width * s, height: bmp.height * s }, editAs: 'oneCell' }); bmp.close();
      }
    }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  }
  async function detay(ad, kayitlar) { // her tedarikçi kutusu ayrı satır
    const g = kayitlar.flatMap(r => r.getirilen.filter(getDolu).map((x, i) => ({ ...x, r, i: i + 1 })));
    if (g.length) await sheet(ad, [['Kod', 14, x => x.r.code], ['Sıra', 7, x => x.i], ['Marka Adı', 18, x => x.r.marka], [kayitlar[0].kind === 'talep' ? 'Talep Eden Kişi' : 'Kime Sunuldu', 20, x => x.r.talepEden || x.r.kime], ['Cinsi', 13, x => x.cins], ['Tedarikçi', 22, x => x.tedarikci], ['Geliş Tarihi', 13, x => xd(x.date)], ['Not', 36, x => x.aciklama]], g);
  }
  const T = data.talep, S = data.sunum, I = data.is;
  if (T?.length) {
    await sheet('Talepler', [['Kod', 14, r => r.code], ['Talep Tarihi', 13, r => xd(r.date)], ['Talep Eden Kişi', 20, r => r.talepEden], ['Marka Adı', 18, r => r.marka], ['Talep Tipi', 24, r => r.tip], ['Talep Şekli', 12, gelis], ['Link / Sözlü Talep', 40, r => gelis(r) === 'Sözlü' ? r.sozlu : linkHucre(r)], ['Talep Durumu', 15, r => DURUM[r.durum]], ['Karşılanma Tarihi', 18, r => xd(r.karsilanma)], ['Model Adı', 22, r => r.model], ['Üretime Döndü', 15, r => uretimde(r) ? 'Evet' : 'Hayır'], ['Tedarikçi', 26, tedAd], ['Açıklama', 36, r => r.aciklama], ['Getirilen Sayısı', 16, r => r.getirilen.filter(getDolu).length]], T);
    await detay('Getirilenler', T);
  }
  if (S?.length) {
    await sheet('Benim Sunduklarım', [['Kod', 14, r => r.code], ['Tarih', 13, r => xd(r.date)], ['Kaynak', 14, r => r.kaynak], ['Rakip Marka / Yer', 22, r => r.rakip], ['Marka Adı', 22, r => r.marka], ['Kime Sunuldu', 20, r => r.kime], ['Link', 40, linkHucre], ['Model Adı', 22, r => r.model], ['Üretime Döndü', 15, r => uretimde(r) ? 'Evet' : 'Hayır'], ['Tedarikçi', 26, tedAd], ['Açıklama', 36, r => r.aciklama], ['Tedarikçi Kaydı Sayısı', 22, r => r.getirilen.filter(getDolu).length]], S);
    await detay('Sunulan Kartela ve Kumaşlar', S);
  }
  if (I?.length) await sheet('İyi İş Örnekleri', [['Yıl', 8, j => +j.date.slice(0, 4)], ['Ay', 12, j => AYLAR[+j.date.slice(5, 7) - 1]], ['Aksiyon Detay', 80, j => j.detay]], I);
  giveFile(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}${/\d$/.test(name) ? '' : '-' + today()}.xlsx`);
}

/* ---------- Yedek: her satır bir kayıt ---------- */
async function yedek() {
  const parts = [JSON.stringify({ t: 'kumas-talep-yedek', v: 1 }) + '\n'];
  for (const x of await all('meta')) { if (x.id.startsWith('sayac')) parts.push(JSON.stringify({ t: 'meta', d: x }) + '\n'); }
  const ids = [...recs.flatMap(recPhotos), ...jobs.flatMap(j => j.photos)];
  for (const id of ids) { const p = await get('photos', id); if (p) parts.push(new Blob([JSON.stringify({ t: 'photo', id, full: await b64(p.full), thumb: await b64(p.thumb) }) + '\n'])); }
  recs.forEach(d => parts.push(JSON.stringify({ t: 'rec', d }) + '\n')); jobs.forEach(d => parts.push(JSON.stringify({ t: 'job', d }) + '\n'));
  parts.push(JSON.stringify({ t: 'son' }) + '\n');
  giveFile(new Blob(parts, { type: 'text/plain' }), `talep-arsivi-yedek-${today()}.txt`, async () => { lastBackup = Date.now(); await put('meta', { id: 'lastBackup', v: lastBackup }); render(); });
}
async function yukle(file) {
  if (!file) return;
  const bad = Object.assign(Error('yedek'), { userMsg: 'Bu dosya geçerli bir yedek değil' });
  const blob = async u => (await fetch(u)).blob(); let n = 0, first = true, son = false;
  const line = async s => {
    if (!s.trim()) return; let x; try { x = JSON.parse(s); } catch { throw first ? bad : Object.assign(Error('yarım'), { userMsg: 'Yedek dosyası eksik ya da bozuk' }); }
    if (first) { if (x.t !== 'kumas-talep-yedek') throw bad; first = false; return; }
    if (x.t === 'photo') { if (!await get('photos', x.id)) await put('photos', { id: x.id, full: await blob(x.full), thumb: await blob(x.thumb) }); }
    else if (x.t === 'meta') { const c = await get('meta', x.d.id); if (!c || c.v < x.d.v) await put('meta', x.d); }
    else if (x.t === 'rec' || x.t === 'job') { const s = x.t === 'rec' ? 'records' : 'jobs', c = await get(s, x.d.id); if (!c || c.updatedAt < x.d.updatedAt) { await put(s, x.d); n++; } }
    else if (x.t === 'son') son = true;
  };
  const dec = new TextDecoder(); let buf = '';
  try {
    for (let o = 0; o < file.size; o += 4194304) {
      buf += dec.decode(await file.slice(o, o + 4194304).arrayBuffer(), { stream: true });
      const l = buf.split('\n'); buf = l.pop(); for (const s of l) await line(s);
    }
    await line(buf); if (first) throw bad;
  } finally { recs = await all('records'); jobs = await all('jobs'); await eskiIsler(); await eskiTedarikci(); }
  render(); toast(son ? `${n} kayıt geri yüklendi` : `Dosya eksik görünüyor, ${n} kayıt yüklendi`);
}

/* ---------- Kendiliğinden güncelleme: GitHub'da yeni sürüm varsa sayfayı yeniler, kayıtlara dokunmaz ---------- */
async function yenile() { // önce tüm dosyaları indirir, hepsi tamamsa önbelleği değiştirip sayfayı yeniler
  const hata = Object.assign(Error('yenile'), { userMsg: 'Güncel sürüm alınamadı, internet bağlantısını kontrol edin' });
  const dosya = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'], t = Date.now();
  let gelen; try { gelen = await Promise.all(dosya.map(f => fetch(`${f}?taze=${t}`, { cache: 'reload' }))); } catch { throw hata; }
  if (gelen.some(x => !x.ok)) throw hata;
  if ('caches' in window) { const c = await caches.open('kumas-talep-v1'); await Promise.all(gelen.map((x, i) => c.put(new URL(dosya[i], location.href.split('#')[0]).href.split('?')[0], x))); }
  try { sessionStorage.setItem('yenilendi', SURUM); } catch { /* yalnızca bilgi mesajı için */ }
  location.reload();
}
async function guncelle() {
  try {
    const { surum } = await (await fetch('surum.json?t=' + Date.now(), { cache: 'no-store' })).json();
    if (+surum <= +SURUM || $('#dlg').open || $('#viewer').open || document.activeElement?.matches('input,textarea,select')) return;
    const son = +sessionStorage.getItem('guncelleme') || 0; if (Date.now() - son < 6e4) return;
    sessionStorage.setItem('guncelleme', Date.now()); location.reload();
  } catch { /* internet yok: mevcut sürümle devam */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) guncelle(); });
/* ---------- Başlangıç ---------- */
document.addEventListener('visibilitychange', () => { if (!document.hidden && dayShown !== today() && /^#?(yeni|sundugum|isler)?$/.test(location.hash)) render(); });
(async () => {
  try {
    db = await openDb(); [recs, jobs] = [await all('records'), await all('jobs')];
    const eski = (await get('meta', 'draft'))?.v; // eskiden iki form tek taslağı paylaşıyordu
    drafts = { talep: eski?.kind === 'talep' ? eski : newDraft('talep'), sunum: (await get('meta', 'draftS'))?.v || (eski?.kind === 'sunum' ? eski : newDraft('sunum')) };
    if (eski?.kind === 'sunum') { await saveDraft(drafts.sunum); await saveDraft(drafts.talep); }
    if (drafts.sunum.kaynak === 'Piyasa') drafts.sunum.kaynak = 'Rakip marka';
    draftIs = (await get('meta', 'draftIs'))?.v || newDraftIs();
    if (!draftIs.items) draftIs = { date: draftIs.date, items: [{ ...newItem(), baslik: draftIs.baslik, detay: draftIs.detay || '', photos: draftIs.photos || [] }] }; // eski sürümden kalan taslak
    draftIs.items.forEach(birlestir); await eskiIsler(); await eskiTedarikci();
    lastBackup = (await get('meta', 'lastBackup'))?.v || 0; render(true);
    const onceki = sessionStorage.getItem('yenilendi');
    if (onceki) { sessionStorage.removeItem('yenilendi'); toast(onceki === SURUM ? 'Uygulama zaten güncel' : 'Güncel sürüm yüklendi'); }
    guncelle(); cleanOrphans().catch(console.error);
  } catch (e) { console.error(e); app.innerHTML = '<h1>Uygulama açılamadı</h1><p>Tarayıcı bu sitede veri saklamaya izin vermiyor. Gizli sekmeyi kapatıp normal sekmede açın.</p>'; }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(console.error);
})();

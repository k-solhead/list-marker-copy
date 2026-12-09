// リスト記号つきコピー
// Ctrl+C（コピー）したとき、CSSで表示されている行頭の番号や記号（1. / ・ / (1) / ※ など）を
// 文字としてテキストに含めます。選択範囲に記号が無い場合は何もせず、通常のコピーになります。
(() => {
  'use strict';

  const BULLET = '・';            // 黒丸系の記号をこの文字にする（'- ' などに変更可）
  const NUMBER_SUFFIX = '. ';     // 番号のあとに付ける文字（'1. ' の '. ' 部分）

  // ---------- 番号の書式 ----------
  const alpha = n => {
    let s = '';
    while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); }
    return s;
  };
  const roman = n => {
    const v = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
    const r = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I'];
    let s = '';
    v.forEach((x, i) => { while (n >= x) { s += r[i]; n -= x; } });
    return s;
  };
  const fmt = (n, type) => {
    type = type || 'decimal';
    if (/^(lower|upper)-(alpha|latin)$/.test(type)) { const a = alpha(n); return type[0] === 'u' ? a.toUpperCase() : a; }
    if (/roman$/.test(type)) { const r = roman(n); return type[0] === 'u' ? r : r.toLowerCase(); }
    if (type === 'decimal-leading-zero' && n < 10) return '0' + n;
    return String(n);
  };

  // ol/ul の中で何番目か（start・value・reversed に対応）
  const ordinal = el => {
    const p = el.parentElement;
    const isOl = p.tagName === 'OL';
    const rev = isOl && p.reversed;
    const items = [...p.children].filter(s => getComputedStyle(s).display === 'list-item');
    let n = isOl && p.hasAttribute('start') ? p.start : (rev ? items.length : 1);
    for (const s of items) {
      if (s.hasAttribute('value')) n = parseInt(s.getAttribute('value'), 10);
      if (s === el) return n;
      n += rev ? -1 : 1;
    }
    return n;
  };

  // 同じタグの兄弟の中で何番目か（CSSカウンターの近似）
  const siblingIndex = el =>
    [...el.parentElement.children].filter(s => s.tagName === el.tagName).indexOf(el) + 1;

  // ::before の content（例: "(" counter(n) ") "）を文字列に展開
  const evalContent = (content, el) => {
    let out = '';
    content.replace(/"((?:[^"\\]|\\.)*)"|counters?\(([^)]*)\)/g, (m, str, args) => {
      if (str !== undefined) {
        out += str.replace(/\\(.)/g, '$1');
      } else {
        const a = args.split(',').map(x => x.trim());
        out += fmt(siblingIndex(el), m.startsWith('counters') ? a[2] : a[1]);
      }
      return m;
    });
    return out;
  };

  // 要素の行頭に表示されている記号を返す（無ければ null）
  const markerOf = el => {
    if (el.tagName === 'SUMMARY') return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return null;

    if (cs.display === 'list-item') {
      const t = cs.listStyleType;
      if (t && t !== 'none') {
        if (/^["']/.test(t)) return { text: t.slice(1, -1), hideBefore: false };
        if (/^(disc|circle|square|disclosure)/.test(t)) return { text: BULLET, hideBefore: false };
        return { text: fmt(ordinal(el), t) + NUMBER_SUFFIX, hideBefore: false };
      }
      if (cs.listStyleImage && cs.listStyleImage !== 'none') return { text: BULLET, hideBefore: false };
    }

    const before = getComputedStyle(el, '::before').content;
    if (!before || before === 'none' || before === 'normal') return null;
    if (/counters?\(/.test(before)) return { text: evalContent(before, el), hideBefore: true };
    if (cs.display === 'list-item' || el.tagName === 'LI') {
      let s = evalContent(before, el).trim();
      if (!s || /[-]/.test(s)) s = BULLET;   // 図形やアイコンフォントは「・」扱い
      return { text: s, hideBefore: true };
    }
    return null;
  };

  const isEditable = el =>
    el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);

  document.addEventListener('copy', e => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount !== 1) return;
    if (isEditable(document.activeElement)) return;   // 入力欄の中のコピーには関与しない

    const range = sel.getRangeAt(0);
    let root = range.commonAncestorContainer;
    if (root.nodeType !== 1) root = root.parentElement;
    if (!root) return;

    // 候補：選択範囲の祖先要素（外側から）＋選択範囲にかかる子孫要素（文書順）
    const cands = [];
    for (let a = root; a && a !== document.body && a !== document.documentElement; a = a.parentElement) cands.unshift(a);
    root.querySelectorAll('*').forEach(el => { if (range.intersectsNode(el)) cands.push(el); });

    const jobs = [];
    for (const el of cands) {
      const pos = range.comparePoint(el, 0);
      if (pos > 0) continue;                        // 選択範囲より後ろ
      let extend = false;
      if (pos < 0) {                                // 項目の先頭が選択開始より前
        const r = document.createRange();
        r.setStart(el, 0);
        r.setEnd(range.startContainer, range.startOffset);
        if (r.toString().trim() !== '') continue;   // 項目の途中から選んだ場合は記号を付けない
        extend = true;
      }
      const m = markerOf(el);
      if (m) jobs.push({ el, ...m, extend });
    }
    if (!jobs.length) return;                       // 記号が無ければ通常のコピー

    const saved = range.cloneRange();
    const style = document.createElement('style');
    style.textContent = '.__mkcopy-hide::before{content:none!important}';
    const undo = [];
    let text = null;
    try {
      (document.head || document.documentElement).appendChild(style);
      let firstExtend = null;
      for (const j of jobs) {
        const span = document.createElement('span');
        span.textContent = j.text;
        j.el.insertBefore(span, j.el.firstChild);
        const oldStyle = j.el.getAttribute('style');
        j.el.style.setProperty('list-style', 'none', 'important');
        if (j.hideBefore) j.el.classList.add('__mkcopy-hide');
        undo.push(() => {
          span.remove();
          if (oldStyle === null) j.el.removeAttribute('style'); else j.el.setAttribute('style', oldStyle);
          if (j.hideBefore) j.el.classList.remove('__mkcopy-hide');
        });
        if (j.extend && !firstExtend) firstExtend = span;
      }
      const r = range.cloneRange();
      if (firstExtend) r.setStartBefore(firstExtend);
      sel.removeAllRanges();
      sel.addRange(r);
      text = sel.toString();
    } catch (err) {
      console.warn('[リスト記号つきコピー]', err);
    } finally {
      undo.reverse().forEach(f => f());
      style.remove();
      sel.removeAllRanges();
      sel.addRange(saved);
    }

    if (text) {
      e.clipboardData.setData('text/plain', text);
      e.preventDefault();
    }
  }, true);
})();

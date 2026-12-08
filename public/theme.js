// Tema claro/escuro: aplica antes de pintar (sem piscar) e liga o botão #btnTheme. Padrão: o do sistema.
(function () {
  var KEY = 'cue.theme';
  var root = document.documentElement;
  function stored() { try { var v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : null; } catch (e) { return null; } }
  function system() { return window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; }
  function apply(t) {
    root.dataset.theme = t;
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'light' ? '#F6F5F1' : '#111214');
    window.dispatchEvent(new CustomEvent('cue-theme', { detail: t }));
  }
  root.dataset.theme = stored() || system();
  document.addEventListener('DOMContentLoaded', function () {
    apply(root.dataset.theme);
    var b = document.getElementById('btnTheme');
    if (!b) return;
    function sync() { var light = root.dataset.theme === 'light'; b.setAttribute('aria-pressed', String(light)); b.title = light ? 'Mudar para o tema escuro' : 'Mudar para o tema claro'; }
    sync();
    b.addEventListener('click', function () {
      var t = root.dataset.theme === 'light' ? 'dark' : 'light';
      try { localStorage.setItem(KEY, t); } catch (e) { /* sem armazenamento */ }
      apply(t); sync();
    });
  });
})();

// Mascot loader shared by every console page. Styles: `.loader` in console.css.
// The first paint uses the same markup, inlined in index.html.

/**
 * @param {string} message What is loading, e.g. "Loading campaigns…"
 * @param {{ full?: boolean }} [options] `full` fills the window and offers a reload if it takes too long.
 */
export function mascotLoader(message, { full = false } = {}) {
  const el = document.createElement('div');
  el.className = 'loader' + (full ? ' loader--full' : '');
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <div class="loader-stage" aria-hidden="true">
      <span class="loader-star"></span><span class="loader-star"></span><span class="loader-star"></span>
      <img src="/assets/img/abrak-mark.png" alt="" width="120" height="120">
      <span class="loader-shadow"></span>
    </div>
    <p class="loader-text"></p>
    <span class="loader-bar" aria-hidden="true"></span>`;
  el.querySelector('.loader-text').textContent = message;
  if (full) {
    const slow = document.createElement('div');
    slow.className = 'loader-slow';
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'btn btn-ghost btn-sm';
    reload.textContent = 'Reload';
    reload.addEventListener('click', () => location.reload());
    slow.append('This is taking longer than usual.', reload);
    el.append(slow);
  }
  return el;
}

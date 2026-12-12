// Render registry: pages/components request a redraw via draw() without
// importing the app shell (which imports them). main.js registers the
// real renderer once at startup. Re-entrant draw() calls during a render
// are coalesced into one follow-up render — never overlapping renders.
let renderer = null;
let rendering = false;
let queued = false;
export function setRenderer(fn) {
  renderer = fn;
}
export function draw() {
  if (!renderer) return;
  if (rendering) {
    queued = true;
    return;
  }
  rendering = true;
  try {
    renderer();
  } catch (e) {
    /* Never a blank page: a render bug shows a recoverable error card.
       The next successful draw() (retry/navigation) replaces it. */
    if (typeof console !== 'undefined') console.error(e);
    const r = document.getElementById('root');
    if (r)
      r.innerHTML =
        '<div class="auth"><div class="card apierr" role="alert"><h3>Something went wrong</h3><p>Please reload the page. Your data is safe on the server.</p><button class="btn" id="mm-reload">Reload</button></div></div>';
      const rb = document.getElementById('mm-reload');
      if (rb) rb.addEventListener('click', () => location.reload());
  } finally {
    rendering = false;
  }
  if (queued) {
    queued = false;
    draw();
  }
}

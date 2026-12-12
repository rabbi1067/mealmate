// Reusable button loading state: spinner + label, disabled, aria-busy.
// Restores the original content; dataset.busy makes double-submit a no-op.

export function setBtnLoading(btn, on, label) {
  if (!btn) return;
  if (on) {
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    btn.dataset.html = btn.innerHTML;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = '<span class="spin" aria-hidden="true"></span>' + (label || '');
  } else {
    delete btn.dataset.busy;
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    if (btn.dataset.html != null) {
      btn.innerHTML = btn.dataset.html;
      delete btn.dataset.html;
    }
  }
}

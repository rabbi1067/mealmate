// User-supplied logo set (assets/). Light file = dark text for light
// backgrounds; -dark file = cream text for dark backgrounds. CSS picks
// by data-theme, else prefers-color-scheme. A capture-phase error listener swaps in
// the inline icon if an asset 404s (no inline handlers; CSP-safe).

export const logoFb = (cls) =>
  '<svg class="logofb ' +
  (cls || '') +
  '" viewBox="0 0 64 64" role="img" aria-label="MealMate"><rect width="64" height="64" rx="15" fill="#2F4A33"/><path d="M18 29 V18 L32 26 L46 18 V29" fill="none" stroke="#F28B72" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 35 H51 C51 45 43 52 32 52 C21 52 13 45 13 35 Z" fill="#F7F1E8"/></svg>';
if (typeof document !== 'undefined')
  document.addEventListener(
    'error',
    (e) => {
      const el = e.target;
      if (el && el.tagName === 'IMG' && el.dataset && el.dataset.fb !== undefined)
        el.outerHTML = logoFb(el.dataset.fb);
    },
    true,
  );
export const LOGO = {
  h: ['assets/mealmate-logo.svg', 'assets/mealmate-logo-dark.svg'],
  stacked: ['assets/mealmate-logo-stacked.svg', 'assets/mealmate-logo-stacked-dark.svg'],
};
export const logoImg = (kind, cls) => {
  kind = kind || 'h';
  if (kind === 'icon')
    return `<img class="logoimg logoicon ${cls || ''}" src="assets/mealmate-icon.svg" alt="MealMate" data-fb="${cls || ''}">`;
  if (kind === 'h')
    return `<span class="logop logoh ${cls || ''}"><img class="logoimg logoicon" src="assets/mealmate-icon.svg" alt="MealMate" data-fb="logoicon"><span class="logoword"><b>Meal<em>Mate</em></b><small>ENGINEER BROTHERS</small></span></span>`;
  const v = LOGO[kind] || LOGO.h;
  return `<span class="logop ${cls || ''}"><img class="logoimg logo-light" src="${v[0]}" alt="MealMate — Engineer Brothers" data-fb="logo-light"><img class="logoimg logo-dark" src="${v[1]}" alt="" aria-hidden="true" data-fb="logo-dark"></span>`;
};
/* Statement/room paper is always white: light variant only (html2canvas-safe,
   same-origin asset; export waits for img decode below). */
export const paperLogo = () =>
  `<img class="stlogo" src="assets/mealmate-logo.svg" alt="MealMate — Engineer Brothers" data-fb="stlogo">`;

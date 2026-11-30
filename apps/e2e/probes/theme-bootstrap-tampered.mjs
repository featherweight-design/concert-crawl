// Claim: a tampered `cc-theme` value in localStorage (an inherited property
// name such as `constructor`) never reaches the page: first paint is a real
// theme, with its colour tokens set on <html>, not a theme named after the
// junk. Needs an engine: the script runs before hydration, from storage the
// page does not control.
export const widths = ['phone'];
export const signedOut = true;

export default async function ({ page, base, check }) {
  for (const junk of ['constructor', '__proto__', 'toString']) {
    await page.addInitScript((value) => {
      try {
        localStorage.setItem('cc-theme', value);
      } catch {}
    }, junk);
    await page.goto(base + '/sign-in', { waitUntil: 'domcontentloaded' });
    const seen = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: document.documentElement.style.getPropertyValue('--bg'),
    }));
    check(
      seen.theme === 'electric' || seen.theme === 'light',
      `${junk}: the page paints a real theme`,
      `data-theme=${seen.theme}`,
    );
    check(
      seen.bg !== '',
      `${junk}: the theme's tokens are set`,
      `bg=${seen.bg}`,
    );
  }
}

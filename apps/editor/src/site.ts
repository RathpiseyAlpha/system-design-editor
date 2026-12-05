/** Resolve public pages and same-origin APIs from root, /app/, /signin/ or /embed/, including static subfolder hosting. */
export const siteUrl = (path = '') => new URL(path, new URL(document.querySelector('meta[name="archboard-root"]')?.getAttribute('content') ?? './', document.baseURI)).toString();

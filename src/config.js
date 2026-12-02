export const IS_BROWSER_DEMO = import.meta.env.VITE_BROWSER_DEMO === "true";
export const IS_HOSTED = import.meta.env.MODE === "hosted";
export const USE_HASH_ROUTING = IS_BROWSER_DEMO || IS_HOSTED;
export const logoUrl = `${import.meta.env.BASE_URL}dagachi-logo.jpg`;
export function inviteUrl(code) {
  const root = new URL(import.meta.env.BASE_URL, location.href).href;
  return `${root}${USE_HASH_ROUTING ? "#/" : ""}lab/join?code=${encodeURIComponent(code)}`;
}

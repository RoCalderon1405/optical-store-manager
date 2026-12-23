const aBase64Url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

export const nuevoToken = () => aBase64Url(crypto.getRandomValues(new Uint8Array(32)));

export const hashToken = async (token: string) =>
  aBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));

/**
 * Friend QR codes and share links. The payload is public (a username is not a secret); adding a
 * friend still needs the other player to accept, so a scanned code only ever opens a profile.
 */
export const APP_SCHEME = 'sidequest';

export function friendLink(username: string): string {
  return `${APP_SCHEME}://u/${username}`;
}

const USERNAME = /^[a-z0-9_]{3,20}$/;

/** Accepts sidequest://u/<name>, https://<any host>/u/<name> and a bare @name. Returns the username or null. */
export function parseFriendLink(raw: string): string | null {
  const text = raw.trim();
  const at = /^@([a-z0-9_]{3,20})$/i.exec(text);
  if (at) return at[1].toLowerCase();
  const m = /^(?:sidequest:\/\/|https?:\/\/[^/\s]+\/)u\/([A-Za-z0-9_]{3,20})\/?(?:[?#].*)?$/.exec(text);
  if (!m) return null;
  const name = m[1].toLowerCase();
  return USERNAME.test(name) ? name : null;
}

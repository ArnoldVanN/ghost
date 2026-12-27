/** How long a connection may take to prove who it is; OpenSSH allows two minutes, for passwords typed by hand. */
export const LOGIN_GRACE_MS = 30_000;
/** Connections that may be logging in at once. Not counted per address, which Railway's TCP proxy hides. */
export const MAX_PENDING_LOGINS = 100;

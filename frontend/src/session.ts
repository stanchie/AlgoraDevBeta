let guestSession = true;

export function setGuestSession(isGuest: boolean): void {
  guestSession = isGuest;
}

export function isGuestSession(): boolean {
  return guestSession;
}

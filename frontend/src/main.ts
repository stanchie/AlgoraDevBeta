import './style.css';
import { ApiError, buyItem, getItems, getPoints, loginWithEmail as apiLogin, logout as apiLogout, registerAccount, updateProfile } from './api';
import { clearAllPlaygroundDrafts } from './data/playgroundStore';
import { initHome } from './game/home';
import type { CanteenShop, GameState } from './game/types';
import { bindUi, closeModal, showModal, updateHud } from './game/ui';
import { getVolume, isMuted, playError, playSuccess, playUiClick, setVolume, toggleMuted } from './game/sound';
import { drawAvatar, isAvatarId, renderAvatarPicker } from './game/avatar';
import { isGuestSession, setGuestSession } from './session';
import type { Item } from './types';

const asset = (name: string): string => `${import.meta.env.BASE_URL}assets/${name}`;
const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('App root was not found.');

const savedName = localStorage.getItem('algora-profile-name') ?? '';
const savedAvatar = localStorage.getItem('algora-avatar-id');
const state: GameState = {
  scene: 'home', points: 0, modalOpen: false, seated: false,
  displayName: savedName, avatarId: isAvatarId(savedAvatar) ? savedAvatar : 'sky', isGuest: true,
};
setGuestSession(true);
bindUi(app, state);
document.addEventListener('click', (event: MouseEvent) => { const btn=(event.target as Element).closest<HTMLButtonElement>('#fullscreen'); if(btn) void document.querySelector<HTMLElement>('#game')?.parentElement?.requestFullscreen(); });

const syncSoundUi = (): void => {
  const toggle = document.querySelector<HTMLButtonElement>('#sound-toggle');
  const slider = document.querySelector<HTMLInputElement>('#sound-volume');
  const muted = isMuted();
  if (toggle) {
    toggle.textContent = muted ? 'Muted' : 'Sound On';
    toggle.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    toggle.setAttribute('aria-pressed', String(muted));
  }
  if (slider) slider.value = String(muted ? 0 : getVolume());
};

let profileNameInput: HTMLInputElement | null = null;
let avatarPicker: HTMLElement | null = null;
let currentPage: 'splash' | 'profile' | 'avatar' | 'save' | 'game' = 'splash';

function showPage(page: typeof currentPage): void {
  currentPage = page;
  document.querySelector<HTMLElement>('#splash')?.classList.toggle('hidden', page !== 'splash');
  document.querySelector<HTMLElement>('#profile')?.classList.toggle('hidden', page !== 'profile');
  document.querySelector<HTMLElement>('#avatar-screen')?.classList.toggle('hidden', page !== 'avatar');
  document.querySelector<HTMLElement>('#welcome')?.classList.toggle('hidden', page !== 'save');
  document.querySelector<HTMLElement>('#home')?.classList.toggle('hidden', page !== 'game');
  document.querySelector<HTMLElement>('#site-header')?.classList.toggle('hidden', page !== 'game');
  document.querySelector<HTMLElement>('#logout')?.classList.toggle('hidden', page !== 'game' || isGuestSession());
  if (page !== 'game') {
    document.querySelector<HTMLElement>('[data-points]')?.classList.add('hidden');
    document.querySelector<HTMLElement>('#avatar-selector')?.classList.add('hidden');
  } else {
    document.querySelector<HTMLElement>('[data-points]')?.classList.remove('hidden');
    document.querySelector<HTMLElement>('#avatar-selector')?.classList.remove('hidden');
  }
}

function paintProfilePreview(container: HTMLElement): void {
  const canvas = container.querySelector<HTMLCanvasElement>('#save-profile-preview');
  const context = canvas?.getContext('2d');
  const name = container.querySelector<HTMLElement>('#save-profile-name');
  if (name) name.textContent = state.displayName;
  if (canvas && context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    drawAvatar(context, state.avatarId, 'down', 0, 0, canvas.width, canvas.height);
  }
}

function saveProfile(): boolean {
  const name = profileNameInput?.value.trim() ?? '';
  if (!profileNameInput?.reportValidity() || !name) {
    const error = document.querySelector<HTMLElement>('#profile-error');
    if (error) {
      error.textContent = 'Enter a name using 2–20 letters, numbers, underscores or spaces.';
      error.classList.remove('hidden');
    }
    return false;
  }
  document.querySelector<HTMLElement>('#profile-error')?.classList.add('hidden');
  state.displayName = name;
  localStorage.setItem('algora-profile-name', name);
  localStorage.setItem('algora-avatar-id', state.avatarId);
  const headerName = document.querySelector<HTMLElement>('#header-name');
  if (headerName) headerName.textContent = name;
  const headerCanvas = document.querySelector<HTMLCanvasElement>('#header-avatar');
  const headerContext = headerCanvas?.getContext('2d');
  if (headerCanvas && headerContext) {
    headerContext.clearRect(0, 0, headerCanvas.width, headerCanvas.height);
    drawAvatar(headerContext, state.avatarId, 'down', 0, 0, headerCanvas.width, headerCanvas.height);
  }
  return true;
}

function showProfile(): void {
  if (profileNameInput) profileNameInput.value = state.displayName;
  const button = document.querySelector<HTMLButtonElement>('#name-continue');
  if (button && profileNameInput) button.disabled = !/^[A-Za-z0-9_ ]{2,20}$/.test(profileNameInput.value.trim());
  showPage('profile');
  profileNameInput?.focus();
}

function showAvatar(): void {
  if (!saveProfile()) return;
  if (avatarPicker) renderAvatarPicker(avatarPicker, state.avatarId, (avatarId) => {
    state.avatarId = avatarId;
    localStorage.setItem('algora-avatar-id', avatarId);
    const preview = document.querySelector<HTMLElement>('#save-profile-preview');
    if (preview) paintProfilePreview(preview);
  });
  showPage('avatar');
}

function showLogin(): void {
  setAccountMode('signin');
  showSaveProgress();
}

function showSaveProgress(): void {
  if (profileNameInput && !saveProfile()) return;
  const panel = document.querySelector<HTMLElement>('.save-profile-card');
  if (panel) paintProfilePreview(panel);
  showPage('save');
}

let accountMode: 'register' | 'signin' = 'register';
function setAccountMode(mode: 'register' | 'signin'): void {
  accountMode = mode;
  const title = document.querySelector<HTMLElement>('#account-title');
  const subtitle = document.querySelector<HTMLElement>('#account-subtitle');
  const password = document.querySelector<HTMLInputElement>('#password');
  const enterButton = document.querySelector<HTMLButtonElement>('#enter');
  const toggle = document.querySelector<HTMLButtonElement>('#account-mode-toggle');
  if (title) title.textContent = mode === 'register' ? 'Create your account' : 'Welcome back';
  if (subtitle) subtitle.textContent = mode === 'register' ? 'Save your name, avatar and progress with email.' : 'Sign in with the email and password you registered.';
  if (password) password.autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  if (enterButton) enterButton.textContent = mode === 'register' ? 'Create account & play' : 'Sign in & play';
  if (toggle) toggle.textContent = mode === 'register' ? 'Already have an account? Sign in' : 'New here? Create an account';
  clearLoginError();
}

function startGuest(): void {
  if (!saveProfile()) return;
  state.isGuest = true;
  state.points = 100;
  setGuestSession(true);
  updateHud(state.points);
  enterClassroom(state.displayName);
}

app.innerHTML = `
  <header id="site-header" class="flex h-20 items-center justify-between border-b border-[#dfe6ee] bg-white px-5 sm:px-8">
    <div class="flex items-center gap-3"><div class="grid size-10 place-items-center rounded-xl bg-[#eaf2ff] text-xl font-bold text-[#3375cb]">[ ]</div><strong class="text-lg sm:text-2xl">Algora</strong></div>
    <span id="nav-step" class="hidden rounded-full bg-[#eaf2ff] px-4 py-2 text-sm font-semibold tracking-wide text-[#3375cb] sm:inline-flex">WELCOME</span>
    <div id="avatar-selector" class="hidden items-center gap-2"><canvas id="header-avatar" width="36" height="44" aria-hidden="true"></canvas><span id="header-name" class="text-sm font-semibold text-[#273d4e]"></span></div>
    <p data-points class="hidden rounded-full bg-[#fff7d7] px-2 py-2 text-xs font-semibold text-[#826018] sm:px-4 sm:text-sm">Points: 100</p>
    <button id="logout" class="hidden rounded-xl border border-[#dfe6ee] bg-white px-4 py-2 text-sm font-semibold text-[#61738b] hover:bg-[#f7fafc]">Log out</button>
  </header>
  <main>
    <section id="splash" class="flow-screen splash-screen" aria-label="Algora welcome">
      <div class="splash-art" aria-hidden="true">
        <img class="splash-room" src="${asset('classroom.svg')}" alt="" />
        <img class="splash-bookshelf" src="${asset('bookshelf.svg')}" alt="" />
        <img class="splash-board" src="${asset('blackboard.svg')}" alt="" />
        <img class="splash-canteen" src="${asset('canteen.svg')}" alt="" />
        <img class="splash-desk splash-desk-one" src="${asset('desk-lower-left.svg')}" alt="" />
        <img class="splash-desk splash-desk-two" src="${asset('desk-lower-right.svg')}" alt="" />
        <img class="splash-student" src="${asset('player.svg')}" alt="" />
      </div>
      <div class="flow-ribbon"><strong>DSA CLASSROOM</strong><span>LEARN · PLAY · GROW</span></div>
      <div class="splash-plaque">
        <p class="splash-eyebrow">A LITTLE PRACTICE. A LOT OF PROGRESS.</p>
        <h1 class="algora-logo">ALGORA CLASSROOM</h1>
        <h2>Big ideas. Small adventures.</h2>
        <p>Learn data structures &amp; algorithms, one quest at a time.</p>
        <button id="splash-start" type="button" class="pixel-button primary">Start adventure</button>
      </div>
      <button id="splash-skip" type="button" class="flow-skip">Skip intro</button>
      <p class="splash-footer">A cozy classroom. A curious mind. Your adventure.</p>
    </section>
    <section id="profile" class="flow-screen profile-screen hidden" aria-label="Explorer profile">
      <div class="profile-art" aria-hidden="true"><img src="${asset('classroom.svg')}" alt="" /></div>
      <div class="flow-ribbon"><strong>DSA CLASSROOM</strong><span>01 / 03 · YOUR NAME</span></div>
      <button id="profile-back" type="button" class="flow-back">← Back</button>
      <div class="profile-panel name-panel">
        <div class="profile-heading"><p class="splash-eyebrow">NEW ADVENTURE / 01</p><h1>What should we call you?</h1><p>Every great adventure starts with a name.</p></div>
        <label for="profile-name">Explorer name</label>
        <input id="profile-name" type="text" minlength="2" maxlength="20" pattern="[A-Za-z0-9_ ]{2,20}" placeholder="Enter your name" autocomplete="nickname" required aria-describedby="profile-name-hint profile-error" />
        <p id="profile-name-hint" class="profile-hint">2–20 characters. Choose a nickname, not your full name.</p>
        <p id="profile-error" class="profile-error hidden" role="alert"></p>
        <button id="name-continue" type="button" class="pixel-button primary" disabled>Continue</button>
        <p class="profile-note">No account needed to start playing.</p>
      </div>
    </section>
    <section id="avatar-screen" class="flow-screen profile-screen hidden" aria-label="Choose your avatar">
      <div class="profile-art" aria-hidden="true"><img src="${asset('classroom.svg')}" alt="" /></div>
      <div class="flow-ribbon"><strong>DSA CLASSROOM</strong><span>02 / 03 · YOUR AVATAR</span></div>
      <button id="avatar-back" type="button" class="flow-back">← Back</button>
      <div class="avatar-panel">
        <p class="splash-eyebrow">WELCOME, EXPLORER / 02</p>
        <h1>Choose your classroom companion</h1>
        <p>Same curious mind. Pick the look that feels like you.</p>
        <div id="avatar-picker" class="avatar-picker" role="group" aria-label="Choose an avatar"></div>
        <p class="profile-error hidden" id="avatar-error" role="alert">Choose an avatar to continue.</p>
        <button id="avatar-continue" type="button" class="pixel-button primary">Continue</button>
      </div>
    </section>
    <section id="welcome" class="flow-screen save-progress-screen hidden" aria-label="Save your progress">
      <div class="profile-art" aria-hidden="true"><img src="${asset('classroom.svg')}" alt="" /></div>
      <div class="flow-ribbon"><strong>DSA CLASSROOM</strong><span>03 / 03 · SAVE PROGRESS · OPTIONAL</span></div>
      <button id="login-back" type="button" class="flow-back">← Back</button>
      <div class="save-panel">
        <aside class="save-profile-card">
          <p>YOUR EXPLORER</p>
          <canvas id="save-profile-preview" width="120" height="150" aria-hidden="true"></canvas>
          <h2 id="save-profile-name"></h2>
          <p>Your next breakthrough<br />is just a quest away.</p>
          <p>Playing as a guest<br />is always an option.</p>
        </aside>
        <div class="save-form">
          <p class="splash-eyebrow">03 / 03 · OPTIONAL</p>
          <h1 id="account-title">Create your account</h1>
          <p id="account-subtitle">Save your name, avatar and progress with email.</p>
          <label for="email">Email</label>
          <input id="email" type="email" maxlength="254" autocomplete="email" required />
          <label for="password">Password</label>
          <input id="password" type="password" minlength="6" autocomplete="new-password" required />
          <p id="login-error" class="profile-error hidden" role="alert"></p>
          <button id="enter" type="button" class="pixel-button primary">Create account &amp; play</button>
          <button id="account-mode-toggle" type="button" class="account-mode-toggle">Already have an account? Sign in</button>
          <button id="continue-guest" type="button" class="pixel-button secondary">Continue as guest</button>
        </div>
      </div>
      <p class="profile-footer">Guest progress is not saved to an account.</p>
    </section>
    <section id="home" class="hidden px-4 pb-10 pt-7 sm:px-6 lg:px-10">
      <div class="mx-auto max-w-[1440px]">
        <p id="section-eyebrow" class="text-xs font-bold tracking-wide text-[#3375cb]">YOUR LEARNING SPACE</p>
        <div class="mt-2 flex items-center justify-between gap-3">
          <h1 id="scene-title" class="text-3xl font-bold sm:text-4xl">Welcome back, alex.</h1>
          <button id="back-to-classroom" class="hidden shrink-0 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#61738b]">← Classroom</button>
        </div>
        <p id="scene-subtitle" class="mt-2 text-lg text-[#61738b]">Algora Data Structures Classroom</p>
        <div class="mt-6 grid gap-5 min-[1404px]:grid-cols-[minmax(0,960px)_328px] min-[1404px]:justify-center">
          <div class="fixed inset-0 z-40 flex items-center justify-center bg-[#101b2b]">
            <canvas id="game" tabindex="0" class="block aspect-video rounded-[16px] border border-[#dfe6ee] bg-white shadow-sm" aria-label="Walkable Algora classroom"></canvas>
            <div id="library-labels" class="pointer-events-none absolute inset-0 hidden" aria-label="Library topic progress labels"></div>
            <p id="game-points" class="absolute left-5 top-5 rounded-full bg-[#fff7d7]/95 px-4 py-2 text-sm font-semibold text-[#826018] shadow">Guest</p>
            <div class="absolute right-5 top-5 flex items-center gap-2">
              <div class="flex items-center gap-2 rounded-lg bg-white/90 px-2.5 py-1.5 text-sm font-semibold text-[#172b45] shadow">
                <button id="sound-toggle" type="button" class="rounded px-1.5 py-0.5 hover:bg-[#eaf2ff] focus:outline-none focus:ring-2 focus:ring-[#3375cb]" aria-label="Mute sound" aria-pressed="false">Sound On</button>
                <input id="sound-volume" type="range" min="0" max="100" value="50" class="w-16 cursor-pointer accent-[#3375cb]" aria-label="Sound volume" />
              </div>
              <button id="fullscreen" class="rounded-lg bg-white/90 px-3 py-2 text-sm font-semibold text-[#172b45] shadow">Fullscreen</button>
            </div>
            <div id="zone-badge" class="pointer-events-none absolute bottom-8 left-1/2 hidden max-w-[calc(100vw-2rem)] -translate-x-1/2 flex items-center gap-2 whitespace-nowrap rounded-xl border border-[#dfe6ee] bg-white px-3 py-2 text-sm font-semibold text-[#172b45] shadow-lg"></div>
          </div>
          <aside id="home-panel" class="rounded-[22px] border border-[#dfe6ee] bg-white p-5 sm:p-6">
            <h2 class="text-xl font-bold">Make your next move</h2>
            <div class="mt-5 space-y-3">
              <article class="rounded-[14px] bg-[#eaf6ef] p-4"><div class="flex items-center gap-3"><b class="text-sm text-[#238265]">01</b><h3 class="text-lg font-semibold">Bookshelf</h3></div><p class="mt-2 text-sm text-[#61738b]">Read at your own pace.</p></article>
              <article class="rounded-[14px] bg-[#fff1e7] p-4"><div class="flex items-center gap-3"><b class="text-sm text-[#b45b1d]">02</b><h3 class="text-lg font-semibold">Blackboard</h3></div><p class="mt-2 text-sm text-[#61738b]">Test yourself. Earn points.</p></article>
              <article class="rounded-[14px] bg-[#fff7d7] p-4"><div class="flex items-center gap-3"><b class="text-sm text-[#826018]">03</b><h3 class="text-lg font-semibold">Canteen</h3></div><p class="mt-2 text-sm text-[#61738b]">Trade points for a treat.</p></article>
            </div>
            <p class="mt-5 text-sm text-[#61738b]">Correct answer = +10 points</p>
          </aside>
          <aside id="canteen-panel" class="fixed right-4 top-16 z-50 hidden max-h-[calc(100vh-5rem)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-[22px] border border-[#dfe6ee] bg-white/95 p-5 shadow-2xl backdrop-blur sm:right-6 sm:p-6">
            <p id="shop-status" class="rounded-[10px] bg-[#fff7d7] px-3 py-2 text-[11px] font-bold tracking-wide text-[#826018]">A SMALL BREAK, WELL EARNED</p>
            <div class="mt-4 rounded-[16px] border border-[#f0dfb7] bg-[#fffaf0] p-4">
              <div class="flex items-center justify-between gap-2"><strong id="canteen-queue-count" class="text-sm text-[#5d4b2a]" aria-live="polite">Queue: 4 waiting</strong><span aria-hidden="true">🥪</span></div>
              <p class="mt-1 text-xs font-semibold tracking-wide text-[#9a7a3f]">FIFO: first in, first out</p>
              <p id="canteen-queue-hint" class="mt-2 text-xs leading-5 text-[#61738b]">Walk to the end of the line and press E to join. Escape leaves the queue.</p>
            </div>
            <p id="canteen-points" class="mt-4 rounded-xl bg-[#eaf6ef] px-4 py-3 text-sm font-bold text-[#238265]" aria-live="polite">100 points to spend</p>
            <h2 id="shop-title" class="mt-4 text-2xl font-bold">Find your next treat.</h2>
            <p id="shop-instructions" class="mt-2 text-sm leading-6 text-[#61738b]">Prices come from the server. Buy only what you can afford.</p>
            <p class="mt-4 text-xs font-bold uppercase tracking-wide text-[#61738b]">Menu · select Buy</p>
            <div id="shop-items" class="mt-5 space-y-3"></div>
            <p id="shop-message" class="mt-4 hidden rounded-xl bg-[#f7fafc] p-3 text-sm leading-6 text-[#61738b]" role="status"></p>
            <button id="back-classroom" class="mt-3 w-full rounded-xl px-4 py-2 text-sm font-semibold text-[#61738b] hover:bg-[#f7fafc]">Back to classroom</button>
          </aside>
        </div>
        <div class="mt-4 flex flex-wrap items-center gap-3 text-sm font-semibold">
          <span class="rounded-lg bg-white px-3 py-2">↑ ↓ ← → &nbsp; Move</span><span class="rounded-lg bg-[#eaf2ff] px-3 py-2 text-[#3375cb]">E &nbsp; Interact with a zone</span><span class="ml-auto text-xs font-normal text-[#61738b]">F1 toggles debug view</span>
        </div>
      </div>
    </section>
  </main>`;

profileNameInput = document.querySelector<HTMLInputElement>('#profile-name');
avatarPicker = document.querySelector<HTMLElement>('#avatar-picker');
if (profileNameInput) profileNameInput.value = state.displayName;
profileNameInput?.addEventListener('input', () => {
  const button = document.querySelector<HTMLButtonElement>('#name-continue');
  if (button) button.disabled = !/^[A-Za-z0-9_ ]{2,20}$/.test(profileNameInput?.value.trim() ?? '');
});
for (const id of ['splash-start', 'splash-skip']) {
  document.querySelector<HTMLButtonElement>(`#${id}`)?.addEventListener('click', showProfile);
}
document.querySelector<HTMLButtonElement>('#profile-back')?.addEventListener('click', () => showPage('splash'));
document.querySelector<HTMLButtonElement>('#name-continue')?.addEventListener('click', showAvatar);
document.querySelector<HTMLButtonElement>('#avatar-back')?.addEventListener('click', showProfile);
document.querySelector<HTMLButtonElement>('#avatar-continue')?.addEventListener('click', showSaveProgress);
document.querySelector<HTMLButtonElement>('#continue-guest')?.addEventListener('click', startGuest);
document.querySelector<HTMLButtonElement>('#login-back')?.addEventListener('click', () => showPage('avatar'));
document.querySelector<HTMLButtonElement>('#account-mode-toggle')?.addEventListener('click', () => {
  setAccountMode(accountMode === 'register' ? 'signin' : 'register');
});
for (const input of document.querySelectorAll<HTMLInputElement>('#email, #password')) {
  input.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Enter') document.querySelector<HTMLButtonElement>('#enter')?.click();
  });
}
avatarPicker?.addEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const choices = [...avatarPicker.querySelectorAll<HTMLButtonElement>('.avatar-choice')];
  if (choices.length === 0) return;
  event.preventDefault();
  const current = Math.max(0, choices.findIndex((choice) => choice.getAttribute('aria-pressed') === 'true'));
  const next = (current + (event.key === 'ArrowRight' ? 1 : -1) + choices.length) % choices.length;
  choices[next].focus();
  choices[next].click();
});
window.addEventListener('request-signin', () => {
  document.querySelector<HTMLElement>('#quiz-page')?.remove();
  document.querySelector<HTMLElement>('#home')?.classList.remove('quiz-page-hidden');
  const content = document.createElement('div');
  const message = document.createElement('p');
  message.textContent = 'Sign in to save your progress.';
  const signIn = document.createElement('button');
  signIn.type = 'button';
  signIn.className = 'mt-5 rounded-xl bg-[#3375cb] px-5 py-3 font-semibold text-white';
  signIn.textContent = 'Sign in';
  signIn.addEventListener('click', () => { closeModal(); showLogin(); });
  content.append(message, signIn);
  showModal('Sign in to save your points', content);
});
showPage('splash');

// The quiz dispatches this after the server has already saved the new balance.
window.addEventListener('points-changed', (event: Event) => {
  if (isGuestSession()) return;
  const points = (event as CustomEvent<{ points: number }>).detail.points;
  state.points = points;
  updateHud(state.points);
  renderShop(); // the canteen's Buy buttons depend on the balance
});

const loginError = document.querySelector<HTMLElement>('#login-error');
const enter = document.querySelector<HTMLButtonElement>('#enter');
const logoutButton = document.querySelector<HTMLButtonElement>('#logout');
let gameStarted = false;

syncSoundUi();
document.querySelector<HTMLButtonElement>('#sound-toggle')?.addEventListener('click', () => {
  const nowMuted = toggleMuted();
  syncSoundUi();
  if (!nowMuted) playUiClick();
});
document.querySelector<HTMLInputElement>('#sound-volume')?.addEventListener('input', (event: Event) => {
  const value = Number((event.target as HTMLInputElement).value);
  setVolume(value);
  syncSoundUi();
});

function showLoginError(message: string): void {
  if (!loginError) return;
  loginError.textContent = message;
  loginError.classList.remove('hidden');
}

function clearLoginError(): void {
  loginError?.classList.add('hidden');
  if (loginError) loginError.textContent = '';
}

/** Turn a failed login into a sentence a student can act on. */
function loginMessageOf(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof TypeError) return 'Cannot reach the server. Is the backend running?';
  return err instanceof Error ? err.message : 'Sign in failed. Try again.';
}

function enterClassroom(name: string): void {
  state.displayName = name;
  document.querySelector<HTMLElement>('#scene-title')!.textContent = `Welcome, ${name}.`;
  document.querySelector<HTMLElement>('#header-name')!.textContent = name;
  showPage('game');
  document.querySelector<HTMLElement>('#home')?.classList.remove('quiz-page-hidden');
  document.querySelector<HTMLElement>('#nav-step')!.textContent = 'CLASSROOM';
  updateHud(state.points);
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const badge = document.querySelector<HTMLElement>('#zone-badge');
  // The canvas scene is built once; a later logout only hides it and clears state.
  if (!gameStarted && canvas && badge) {
    gameStarted = true;
    initHome(canvas, state, badge);
  }
}

enter?.addEventListener('click', () => {
  const input = document.querySelector<HTMLInputElement>('#email');
  const password = document.querySelector<HTMLInputElement>('#password');
  if (!input?.reportValidity() || !password?.reportValidity()) return;
  clearLoginError();
  enter.disabled = true;
  const originalLabel = enter.textContent;
  enter.textContent = accountMode === 'register' ? 'Creating account…' : 'Signing in…';
  void (async () => {
    try {
      const me = accountMode === 'register'
        ? await registerAccount(input.value.trim(), password.value, state.displayName, state.avatarId)
        : await apiLogin(input.value.trim(), password.value);
      if (accountMode === 'signin') await updateProfile(state.displayName, state.avatarId);
      state.isGuest = false;
      setGuestSession(false);
      state.points = me.points;
      updateHud(state.points);
      enterClassroom(state.displayName || me.username);
      if (state.scene === 'canteen') {
        if (selectedShop) openShopPanel();
        else { shopMessage(''); void refreshPoints(); void loadShop(); }
      }
      password.value = '';
    } catch (err) {
      showLoginError(loginMessageOf(err));
    } finally {
      enter.disabled = false;
      enter.textContent = originalLabel;
    }
  })();
});

logoutButton?.addEventListener('click', () => {
  void (async () => {
    try {
      await apiLogout();
    } catch {
      // Even if the server call fails, drop the local session so the screen is safe to show.
    }
    // Clear account state and drafts, then return to the profile step.
    state.isGuest = true;
    setGuestSession(true);
    state.points = 0;
    state.scene = 'home';
    state.modalOpen = false;
    state.seated = false;
    selectedShop = null;
    shopItems = [];
    wasInCanteen = false;
    clearAllPlaygroundDrafts();
    updateHud(state.points);
    renderShop();
    window.dispatchEvent(new CustomEvent('canteen-menu-updated', { detail: shopItems }));
    shopMessage('');
    window.dispatchEvent(new CustomEvent('shop-selected', { detail: null }));
    document.querySelector<HTMLElement>('#nav-step')!.textContent = 'WELCOME';
    clearLoginError();
    showProfile();
  })();
});

let wasInCanteen = false;

const syncScene = (): void => {
  const canteen = state.scene === 'canteen'; const library = state.scene === 'library';
  if (canteen && !wasInCanteen) {
    // Entering the canteen: pull the balance and the menu from the server before drawing.
    wasInCanteen = true;
    shopMessage('');
    void refreshPoints();
    void loadShop();
  } else if (!canteen) {
    wasInCanteen = false;
  }
  document.querySelector<HTMLElement>('#nav-step')!.textContent = canteen ? 'CANTEEN' : library ? 'LIBRARY' : 'CLASSROOM';
  document.querySelector<HTMLElement>('#nav-step')!.classList.toggle('bg-[#fff7d7]', canteen);
  document.querySelector<HTMLElement>('#nav-step')!.classList.toggle('text-[#826018]', canteen);
  document.querySelector<HTMLElement>('#nav-step')!.classList.toggle('bg-[#eaf2ff]', !canteen);
  document.querySelector<HTMLElement>('#nav-step')!.classList.toggle('text-[#3375cb]', !canteen);
  document.querySelector<HTMLElement>('#section-eyebrow')!.textContent = canteen ? 'THE CAMPUS CANTEEN' : 'YOUR LEARNING SPACE';
  document.querySelector<HTMLElement>('#scene-title')!.textContent = canteen ? 'A little market. A well-earned break.' : library ? 'Find a topic and take a seat.' : `Welcome, ${state.displayName}.`;
  document.querySelector<HTMLElement>('#scene-subtitle')!.textContent = canteen ? 'Join the line, wait your turn, then pick up a treat.' : library ? 'Explore the shelves and study at a table.' : 'Algora Data Structures Classroom';
  document.querySelector<HTMLElement>('#home-panel')!.classList.toggle('hidden', canteen);
  document.querySelector<HTMLElement>('#canteen-panel')!.classList.toggle('hidden', !canteen);
  document.querySelector<HTMLElement>('#back-to-classroom')!.classList.toggle('hidden', !canteen);
  document.querySelector<HTMLElement>('#avatar-selector')!.classList.remove('hidden');
};
window.addEventListener('game-scene-change', syncScene);
document.querySelector<HTMLButtonElement>('#back-classroom')?.addEventListener('click', () => {
  state.scene = 'home';
  syncScene();
});
document.querySelector<HTMLButtonElement>('#back-to-classroom')?.addEventListener('click', () => {
  state.scene = 'home';
  syncScene();
});

let selectedShop: CanteenShop | null = null;
let shopItems: Item[] = [];
let buying = false;

function shopMessage(text: string, isError = false): void {
  const element = document.querySelector<HTMLElement>('#shop-message');
  if (!element) return;
  element.textContent = text;
  element.classList.toggle('hidden', !text);
  element.classList.toggle('bg-[#fdecec]', isError);
  element.classList.toggle('text-[#b42318]', isError);
  element.classList.toggle('font-semibold', isError);
  element.classList.toggle('bg-[#f7fafc]', !isError);
  element.classList.toggle('text-[#61738b]', !isError);
}

function updateCanteenPoints(points: number): void {
  const balance = document.querySelector<HTMLElement>('#canteen-points');
  if (balance) balance.textContent = `${points} points to spend`;
}

/** Rebuild the menu from the server's items and prices. Buy is disabled when unaffordable. */
function renderShop(): void {
  const list = document.querySelector<HTMLElement>('#shop-items');
  if (!list) return;
  list.replaceChildren();
  if (!selectedShop) {
    const prompt = document.createElement('p');
    prompt.className = 'rounded-xl border border-dashed border-[#dfe6ee] p-4 text-sm text-[#61738b]';
    prompt.textContent = 'Join a stall’s line. Its menu and Buy buttons appear when it’s your turn.';
    list.append(prompt);
    return;
  }
  const itemPatterns: Record<CanteenShop['id'], RegExp> = {
    juice: /juice|drink/i,
    sandwich: /sandwich|lunch/i,
    cookies: /cookie|snack|cake/i,
  };
  const stallItems = shopItems.filter((item) => itemPatterns[selectedShop!.id].test(item.name));
  if (stallItems.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'rounded-xl bg-[#f7fafc] p-4 text-sm text-[#61738b]';
    empty.textContent = 'No items are available at this stall right now.';
    list.append(empty);
    return;
  }
  for (const item of stallItems) {
    const affordable = state.points >= item.cost;
    const row = document.createElement('div');
    row.className = 'flex items-center justify-between gap-3 rounded-[14px] bg-[#f7fafc] p-3';

    const info = document.createElement('div');
    const name = document.createElement('h3');
    name.className = 'font-semibold';
    name.textContent = item.name;
    const cost = document.createElement('p');
    cost.className = 'text-xs text-[#61738b]';
    cost.textContent = `${item.cost} points`;
    info.append(name, cost);

    const buy = document.createElement('button');
    buy.type = 'button';
    buy.textContent = affordable ? 'Buy' : 'Not enough points';
    buy.disabled = !affordable || buying;
    buy.className =
      'shrink-0 rounded-lg bg-[#826018] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50';
    buy.addEventListener('click', () => { void buyItemById(item); });

    row.append(info, buy);
    list.append(row);
  }
}

async function refreshPoints(): Promise<void> {
  try {
    const { points } = await getPoints();
    state.points = points;
    updateHud(state.points);
    updateCanteenPoints(state.points);
    renderShop();
  } catch {
    // Keep the last known value; the server will correct it on the next successful call.
  }
}

async function loadShop(): Promise<void> {
  try {
    shopItems = await getItems();
    window.dispatchEvent(new CustomEvent('canteen-menu-updated', { detail: shopItems }));
    renderShop();
  } catch (err) {
    shopItems = [];
    window.dispatchEvent(new CustomEvent('canteen-menu-updated', { detail: shopItems }));
    shopMessage(err instanceof ApiError ? err.message : 'Could not load the menu. Is the server running?', true);
  }
}

async function buyItemById(item: Item): Promise<void> {
  if (buying) return;
  buying = true;
  renderShop();
  try {
    const result = await buyItem(item.id);
    state.points = result.totalPoints; // the server's new balance is the only source of truth
    updateHud(state.points);
    updateCanteenPoints(state.points);
    window.dispatchEvent(new CustomEvent('snack-purchased', { detail: item.name }));
    playSuccess();
    shopMessage(result.message);
  } catch (err) {
    playError();
    shopMessage(err instanceof ApiError ? err.message : 'Purchase failed. Try again.', true);
    await refreshPoints();
  } finally {
    buying = false;
    renderShop();
  }
}

/** Pressing E at a counter: bring the server-driven shop panel up and put focus in it. */
function openShopPanel(): void {
  shopMessage('');
  void refreshPoints();
  void loadShop();
  document.querySelector<HTMLElement>('#canteen-panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  window.setTimeout(() => {
    const buy = [...document.querySelectorAll<HTMLButtonElement>('#shop-items button')].find((button) => !button.disabled);
    buy?.focus();
  }, 250);
}

window.addEventListener('shop-selected', (event: Event) => {
  // Only an E press carries a shop; the price is never read from here, only the name.
  selectedShop = (event as CustomEvent<CanteenShop | null>).detail;
  document.querySelector<HTMLElement>('#shop-status')!.textContent = selectedShop ? 'COUNTER NEARBY' : 'A SMALL BREAK, WELL EARNED';
  document.querySelector<HTMLElement>('#shop-title')!.textContent = selectedShop ? selectedShop.name : 'Find your next treat.';
  document.querySelector<HTMLElement>('#shop-instructions')!.textContent = selectedShop
    ? `${selectedShop.item} · choose an item below and press Buy.`
    : 'Prices come from the server. Buy only what you can afford.';
  renderShop();
  if (selectedShop) openShopPanel();
});

window.addEventListener('canteen-queue-update', (event: Event) => {
  const detail = (event as CustomEvent<{ waiting: number; playerQueued: boolean; playerAtCounter: boolean }>).detail;
  const count = document.querySelector<HTMLElement>('#canteen-queue-count');
  const hint = document.querySelector<HTMLElement>('#canteen-queue-hint');
  if (count) count.textContent = `Queue: ${detail.waiting} waiting`;
  if (hint) hint.textContent = detail.playerAtCounter
    ? 'Your turn! Choose an item below and press Buy. Escape closes the counter.'
    : detail.playerQueued
      ? 'You’re in line. The line moves forward as each person is served. Escape leaves the queue.'
      : 'Walk to the end of the line and press E to join. Escape leaves the queue.';
});

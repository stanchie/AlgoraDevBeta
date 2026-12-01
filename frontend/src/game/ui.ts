import { startQuiz as openQuiz } from '../ui/quiz';
import { playDoor, playUiClick } from './sound';
import type { GameState } from './types';

let modalRoot: HTMLElement | null = null;
let appRoot: HTMLElement | null = null;
let state: GameState | null = null;
let modalCloseCallback: (() => void) | null = null;

type ModalOptions = { size?: 'default' | 'large'; onClose?: () => void };

export function bindUi(root: HTMLElement, gameState: GameState): void {
  appRoot = root;
  state = gameState;
}

export function showModal(title: string, content: HTMLElement, options: ModalOptions = {}): void {
  if (!appRoot || !state) return;
  const wasOpen = Boolean(modalRoot);
  closeModal(false);
  if (!wasOpen) playUiClick();
  state.modalOpen = true;
  modalRoot = document.createElement('div');
  modalRoot.className = 'fixed inset-0 z-50 flex items-center justify-center bg-[#172b45]/45 p-4 opacity-0 transition-opacity duration-200 motion-reduce:transition-none';
  modalRoot.setAttribute('role', 'presentation');
  const card = document.createElement('section');
  const isLarge = options.size === 'large';
  card.className = isLarge
    ? 'flex max-h-[90vh] w-full max-w-[min(96vw,1180px)] flex-col overflow-hidden rounded-2xl border border-[#dfe6ee] bg-white p-4 shadow-2xl sm:p-6'
    : 'w-full max-w-[min(90vw,900px)] rounded-2xl border border-[#dfe6ee] bg-white p-7 shadow-2xl';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.tabIndex = -1;
  const header = document.createElement('div');
  header.className = 'flex shrink-0 items-center justify-between gap-3';
  const heading = document.createElement('h2');
  heading.className = isLarge ? 'text-xl font-bold text-[#172b45] sm:text-2xl' : 'text-2xl font-bold text-[#172b45]';
  heading.textContent = title;
  header.append(heading);
  if (isLarge) {
    const closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.className = 'shrink-0 rounded-lg p-1.5 text-xl leading-none text-[#61738b] hover:bg-[#f7fafc] hover:text-[#172b45] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb]';
    closeX.setAttribute('aria-label', 'Close');
    closeX.textContent = '×';
    closeX.addEventListener('click', () => closeModal());
    header.append(closeX);
    content.classList.add('mt-2', 'flex', 'min-h-0', 'flex-1', 'flex-col', 'text-base', 'leading-6', 'text-[#61738b]');
    card.append(header, content);
  } else {
    content.classList.add('mt-3', 'text-base', 'lg:text-lg', 'xl:text-xl', 'leading-7', 'text-[#61738b]');
    const close = document.createElement('button');
    close.className = 'mt-6 rounded-xl bg-[#3375cb] px-5 py-3 font-semibold text-white hover:bg-[#2865b2]';
    close.textContent = 'Close';
    close.addEventListener('click', () => closeModal());
    card.append(header, content, close);
  }
  modalRoot.append(card);
  modalRoot.addEventListener('click', (event) => {
    if (event.target === modalRoot) closeModal();
  });
  appRoot.append(modalRoot);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    modalRoot.classList.remove('opacity-0');
    modalRoot.classList.add('opacity-100');
  } else {
    const activeModal = modalRoot;
    window.requestAnimationFrame(() => {
      activeModal.classList.remove('opacity-0');
      activeModal.classList.add('opacity-100');
    });
  }
  modalCloseCallback = options.onClose ?? null;
  const firstFocusable = card.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href]');
  (firstFocusable ?? card).focus({ preventScroll: true });
}

export function closeModal(notify = true): void {
  const target = modalRoot;
  modalRoot = null;
  if (state) state.modalOpen = false;
  const callback = modalCloseCallback;
  modalCloseCallback = null;
  if (!target) {
    if (notify) callback?.();
    return;
  }
  if (notify) playUiClick();
  if (!notify || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    target.remove();
    if (notify) callback?.();
    return;
  }
  target.classList.add('opacity-0', 'pointer-events-none');
  target.classList.remove('opacity-100');
  window.setTimeout(() => {
    target.remove();
    if (notify) callback?.();
  }, 200);
}

function placeholder(title: string, message: string): void {
  const content = document.createElement('p');
  content.textContent = message;
  showModal(title, content);
}

export function openLessons(): void {
  placeholder('Bookshelf', 'Lessons will appear here. Choose a topic to begin learning.');
}

export function startQuiz(): void {
  // Integration edit: the real Blackboard quiz lives in ../ui/quiz (Fhil's feature file).
  // It draws into the shared modal itself, so nothing else here needs to change.
  openQuiz();
}

export function goToCanteen(): void {
  if (!state) return;
  playDoor();
  state.scene = 'canteen';
  window.dispatchEvent(new Event('game-scene-change'));
}

export function updateHud(points: number): void {
  const score = document.querySelector<HTMLElement>('[data-points]');
  const value = state?.isGuest ? 'Guest' : `Points: ${points}`;
  if (score) score.textContent = value;
  const gameScore = document.querySelector<HTMLElement>('#game-points');
  if (gameScore) gameScore.textContent = value;
}

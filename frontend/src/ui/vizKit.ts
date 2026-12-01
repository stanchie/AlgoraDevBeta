// Shared helpers for topic visualizers (models stay in each topic file).
export const VIZ_DURATION_MS = 400;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, classes = '', text?: string): HTMLElementTagNameMap[K] {
  const value = document.createElement(tag);
  if (classes) value.className = classes;
  if (text !== undefined) value.textContent = text;
  return value;
}

export function motionOk(): boolean {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function wait(ms: number): Promise<void> {
  if (!motionOk()) return Promise.resolve();
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

export async function animate(elNode: HTMLElement, frames: Keyframe[], duration = VIZ_DURATION_MS): Promise<void> {
  if (!motionOk()) return;
  const anim = elNode.animate(frames, {
    duration,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    fill: 'forwards',
  });
  try {
    await anim.finished;
  } catch {
    // cancelled — ignore
  }
  anim.cancel();
}

export function parseValue(raw: string): string | null {
  const v = raw.trim();
  return v === '' ? null : v.slice(0, 3);
}

export function parseIndex(raw: string, maxExclusive: number): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n >= maxExclusive) return null;
  return n;
}

export type VizParts = {
  wrap: HTMLElement;
  log: (message: string) => void;
  setBusy: (busy: boolean) => void;
  registerBtn: (btn: HTMLButtonElement) => void;
};

/** Builds the standard card shell: heading, stage, meta, controls slot, aria-live log. */
export function createVizShell(title: string): VizParts & {
  stage: HTMLElement;
  meta: HTMLElement;
  controls: HTMLElement;
  valueInput: HTMLInputElement;
  indexInput: HTMLInputElement;
} {
  const wrap = el('section', 'space-y-3 rounded-xl border border-[#dfe6ee] bg-white p-4');
  wrap.setAttribute('aria-label', title);
  wrap.append(el('h4', 'text-base font-bold text-[#172b45]', title));

  const stage = el('div', 'min-h-16');
  wrap.append(stage);

  const meta = el('p', 'text-sm font-semibold text-[#61738b]');
  wrap.append(meta);

  const controls = el('div', 'flex flex-wrap items-end gap-2');
  wrap.append(controls);

  const valueInput = el('input', 'w-20 rounded-lg border border-[#dfe6ee] px-2 py-1.5 text-sm text-[#172b45] outline-none focus:ring-2 focus:ring-[#3375cb]');
  valueInput.type = 'text';
  valueInput.maxLength = 3;
  valueInput.placeholder = 'val';
  valueInput.value = '5';
  valueInput.setAttribute('aria-label', 'Value (max 3 characters)');
  const valueLabel = el('label', 'flex flex-col gap-1 text-xs font-semibold text-[#61738b]');
  valueLabel.append(document.createTextNode('Value'), valueInput);

  const indexInput = el('input', 'w-16 rounded-lg border border-[#dfe6ee] px-2 py-1.5 text-sm text-[#172b45] outline-none focus:ring-2 focus:ring-[#3375cb]');
  indexInput.type = 'number';
  indexInput.min = '0';
  indexInput.value = '0';
  indexInput.setAttribute('aria-label', 'Index or position');
  const indexLabel = el('label', 'flex flex-col gap-1 text-xs font-semibold text-[#61738b]');
  indexLabel.append(document.createTextNode('Index'), indexInput);
  controls.append(valueLabel, indexLabel);

  const logBox = el('div', 'rounded-lg bg-[#f7fafc] p-3 text-sm leading-6 text-[#61738b]');
  logBox.setAttribute('aria-live', 'polite');
  logBox.setAttribute('role', 'log');
  logBox.setAttribute('aria-label', 'Step log');
  wrap.append(logBox);

  const logLines: string[] = [];
  const log = (message: string): void => {
    logLines.push(message);
    if (logLines.length > 8) logLines.shift();
    logBox.replaceChildren();
    for (const line of logLines) logBox.append(el('p', '', line));
  };

  const buttons: HTMLButtonElement[] = [];
  const registerBtn = (btn: HTMLButtonElement): void => { buttons.push(btn); };

  const setBusy = (busy: boolean): void => {
    for (const btn of buttons) btn.disabled = busy;
  };

  return { wrap, stage, meta, controls, valueInput, indexInput, log, setBusy, registerBtn };
}

export function vizButton(text: string, action: () => void): HTMLButtonElement {
  const btn = el('button', 'rounded-lg border border-[#dfe6ee] px-3 py-1.5 text-sm font-semibold text-[#3375cb] hover:bg-[#eaf2ff] disabled:cursor-not-allowed disabled:opacity-40', text);
  btn.type = 'button';
  btn.addEventListener('click', () => { void action(); });
  return btn;
}

/** Chip used to draw list / stack / queue cells. */
export function chip(text: string, classes = ''): HTMLElement {
  return el('div', `flex h-12 min-w-14 items-center justify-center rounded-lg border-2 border-[#dfe6ee] bg-white px-3 font-mono text-base font-bold text-[#172b45] transition duration-300 motion-reduce:transition-none ${classes}`, text);
}

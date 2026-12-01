// Reusable fixed-capacity array model (T | undefined slots). DOM code lives below.
export type ArrayOpResult<T> = { ok: boolean; moved: number; value?: T };

export class ArrayModel<T> {
  private slots: (T | undefined)[];
  private count = 0;
  private cap: number;

  constructor(initialCapacity = 5) {
    this.cap = Math.max(1, initialCapacity);
    this.slots = Array.from({ length: this.cap }, () => undefined);
  }

  get size(): number { return this.count; }
  get capacity(): number { return this.cap; }
  get isFull(): boolean { return this.count >= this.cap; }

  slotAt(index: number): T | undefined {
    return index >= 0 && index < this.cap ? this.slots[index] : undefined;
  }

  snapshot(): (T | undefined)[] {
    return this.slots.slice();
  }

  append(value: T): ArrayOpResult<T> {
    if (this.isFull) return { ok: false, moved: 0 };
    this.slots[this.count] = value;
    this.count += 1;
    return { ok: true, moved: 0, value };
  }

  insert(index: number, value: T): ArrayOpResult<T> {
    if (this.isFull || !Number.isInteger(index) || index < 0 || index > this.count) {
      return { ok: false, moved: 0 };
    }
    for (let i = this.count; i > index; i -= 1) {
      this.slots[i] = this.slots[i - 1];
    }
    this.slots[index] = value;
    this.count += 1;
    return { ok: true, moved: this.count - 1 - index, value };
  }

  deleteAt(index: number): ArrayOpResult<T> {
    if (!Number.isInteger(index) || index < 0 || index >= this.count) {
      return { ok: false, moved: 0 };
    }
    const moved = this.count - 1 - index;
    for (let i = index; i < this.count - 1; i += 1) {
      this.slots[i] = this.slots[i + 1];
    }
    this.slots[this.count - 1] = undefined;
    this.count -= 1;
    return { ok: true, moved };
  }

  pop(): ArrayOpResult<T> {
    if (this.count === 0) return { ok: false, moved: 0 };
    const value = this.slots[this.count - 1];
    this.slots[this.count - 1] = undefined;
    this.count -= 1;
    return { ok: true, moved: 0, value };
  }

  grow(): { ok: boolean; capacity: number; copied: number } {
    if (this.cap >= 64) return { ok: false, capacity: this.cap, copied: 0 };
    const nextCap = this.cap * 2;
    const next: (T | undefined)[] = Array.from({ length: nextCap }, () => undefined);
    for (let i = 0; i < this.count; i += 1) next[i] = this.slots[i];
    this.slots = next;
    this.cap = nextCap;
    return { ok: true, capacity: nextCap, copied: this.count };
  }

  reset(initialCapacity = 5, seed: readonly T[] = []): void {
    this.cap = Math.max(1, initialCapacity);
    this.slots = Array.from({ length: this.cap }, () => undefined);
    const n = Math.min(seed.length, this.cap);
    for (let i = 0; i < n; i += 1) this.slots[i] = seed[i];
    this.count = n;
  }
}

const DURATION_MS = 400;
const INITIAL_CAPACITY = 5;
// Example values so the board is never blank on first open.
const EXAMPLE_VALUES = ['10', '20', '30'] as const;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classes = '', text?: string): HTMLElementTagNameMap[K] {
  const value = document.createElement(tag);
  if (classes) value.className = classes;
  if (text !== undefined) value.textContent = text;
  return value;
}

function motionOk(): boolean {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function wait(ms: number): Promise<void> {
  if (!motionOk()) return Promise.resolve();
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

async function animate(elNode: HTMLElement, frames: Keyframe[], duration = DURATION_MS): Promise<void> {
  if (!motionOk()) return;
  const anim = elNode.animate(frames, {
    duration,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    fill: 'forwards',
  });
  try {
    await anim.finished;
  } catch {
    // Animation cancelled — ignore.
  }
  anim.cancel();
}

export function arrayVisualizer(): HTMLElement {
  const model = new ArrayModel<string>(INITIAL_CAPACITY);
  model.reset(INITIAL_CAPACITY, EXAMPLE_VALUES);
  let moves = 0;
  let busy = false;

  const wrap = el('section', 'space-y-3 rounded-xl border border-[#dfe6ee] bg-white p-4');
  wrap.setAttribute('aria-label', 'Array visualizer');
  wrap.append(el('h4', 'text-base font-bold text-[#172b45]', 'Array visualizer'));

  const slotsRow = el('div', 'flex flex-wrap items-end gap-3');
  slotsRow.setAttribute('role', 'list');
  slotsRow.setAttribute('aria-label', 'Array slots');
  wrap.append(slotsRow);

  const meta = el('p', 'text-sm font-semibold text-[#61738b]');
  wrap.append(meta);

  const fullMsg = el('div', 'hidden items-center gap-2 rounded-lg bg-[#fff4e5] px-3 py-2 text-sm text-[#8a5a00]');
  const fullText = el('span', '', '');
  const growBtn = el('button', 'rounded-lg bg-[#d97706] px-3 py-1 text-xs font-semibold text-white hover:bg-[#b45309] disabled:cursor-not-allowed disabled:opacity-50', 'Grow');
  growBtn.type = 'button';
  growBtn.disabled = true;
  fullMsg.append(fullText, growBtn);
  wrap.append(fullMsg);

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
  indexInput.max = '4';
  indexInput.value = '0';
  indexInput.setAttribute('aria-label', 'Index');
  const indexLabel = el('label', 'flex flex-col gap-1 text-xs font-semibold text-[#61738b]');
  indexLabel.append(document.createTextNode('Index'), indexInput);

  function controlBtn(text: string, action: () => void): HTMLButtonElement {
    const btn = el('button', 'rounded-lg border border-[#dfe6ee] px-3 py-1.5 text-sm font-semibold text-[#3375cb] hover:bg-[#eaf2ff] disabled:cursor-not-allowed disabled:opacity-40', text);
    btn.type = 'button';
    btn.addEventListener('click', () => { void action(); });
    return btn;
  }

  const appendBtn = controlBtn('Append', () => { void runAppend(); });
  const insertBtn = controlBtn('Insert at index', () => { void runInsert(); });
  const deleteBtn = controlBtn('Delete at index', () => { void runDelete(); });
  const popBtn = controlBtn('Pop', () => { void runPop(); });
  const resetBtn = controlBtn('Reset', () => { void runReset(); });
  controls.append(valueLabel, indexLabel, appendBtn, insertBtn, deleteBtn, popBtn, resetBtn);

  const logBox = el('div', 'rounded-lg bg-[#f7fafc] p-3 text-sm leading-6 text-[#61738b]');
  logBox.setAttribute('aria-live', 'polite');
  logBox.setAttribute('role', 'log');
  logBox.setAttribute('aria-label', 'Step log');
  wrap.append(logBox);

  const logLines: string[] = [];
  function log(message: string): void {
    logLines.push(message);
    if (logLines.length > 8) logLines.shift();
    logBox.replaceChildren();
    for (const line of logLines) logBox.append(el('p', '', line));
  }

  function parseIndex(raw: string, maxExclusive: number): number | null {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n >= maxExclusive) return null;
    return n;
  }

  function setBusy(value: boolean): void {
    busy = value;
    for (const btn of [appendBtn, insertBtn, deleteBtn, popBtn, resetBtn]) {
      btn.disabled = value;
    }
    growBtn.disabled = value || !model.isFull;
  }

  function renderMeta(): void {
    meta.textContent = `size ${model.size} / capacity ${model.capacity} · moves ${moves}`;
    indexInput.max = String(Math.max(0, model.capacity - 1));
    const isFull = model.isFull;
    fullMsg.classList.toggle('hidden', !isFull);
    fullMsg.classList.toggle('flex', isFull);
    fullText.textContent = isFull
      ? `Array is full (size ${model.size} / capacity ${model.capacity}).`
      : '';
    growBtn.disabled = busy || !isFull;
  }

  function setCell(index: number, text: string): void {
    const cell = cells[index];
    if (!cell) return;
    cell.textContent = text;
    cell.setAttribute('aria-label', text === '' ? `Empty slot ${index}` : `Slot ${index}: ${text}`);
    cell.classList.toggle('border-dashed', text === '');
    cell.classList.toggle('border-[#c5d0dc]', text === '');
    cell.classList.toggle('border-[#dfe6ee]', text !== '');
    cell.classList.toggle('bg-white', text !== '');
    cell.classList.toggle('bg-[#f7fafc]', text === '');
  }

  function cellText(index: number): string {
    return cells[index]?.textContent ?? '';
  }

  /** Moving item: amber flash so the eye follows the value. */
  function markMoving(cell: HTMLDivElement, on: boolean): void {
    cell.classList.toggle('bg-[#fff3bf]', on);
    cell.classList.toggle('border-[#e6a700]', on);
    cell.classList.toggle('shadow-md', on);
    if (!on) {
      const empty = (cell.textContent ?? '') === '';
      cell.classList.toggle('bg-white', !empty);
      cell.classList.toggle('bg-[#f7fafc]', empty);
      cell.classList.toggle('border-[#dfe6ee]', !empty);
      cell.classList.toggle('border-[#c5d0dc]', empty);
      cell.classList.toggle('border-dashed', empty);
    }
  }

  /** Target cell for a new value: green flash. */
  function markTarget(cell: HTMLDivElement, on: boolean): void {
    cell.classList.toggle('bg-[#d3f4e2]', on);
    cell.classList.toggle('border-[#238265]', on);
    cell.classList.toggle('border-[#dfe6ee]', !on);
    cell.classList.toggle('bg-white', !on);
  }

  /** Deleted value: red flash while it fades away. */
  function markRemoved(cell: HTMLDivElement, on: boolean): void {
    cell.classList.toggle('bg-[#ffe0e0]', on);
    cell.classList.toggle('border-[#c23b3b]', on);
    cell.classList.toggle('text-[#c23b3b]', on);
  }

  function buildSlots(): HTMLDivElement[] {
    const built: HTMLDivElement[] = [];
    slotsRow.replaceChildren();
    const snapshot = model.snapshot();
    for (let i = 0; i < model.capacity; i += 1) {
      const slot = el('div', 'flex flex-col items-center gap-1');
      slot.setAttribute('role', 'listitem');
      const cell = el('div', 'flex h-14 w-16 items-center justify-center rounded-lg border-2 font-mono text-base font-bold text-[#172b45] transition duration-300 motion-reduce:transition-none');
      const value = snapshot[i];
      cell.textContent = value === undefined ? '' : value;
      if (value === undefined) {
        cell.className += ' border-dashed border-[#c5d0dc] bg-[#f7fafc]';
        cell.setAttribute('aria-label', `Empty slot ${i}`);
      } else {
        cell.className += ' border-[#dfe6ee] bg-white';
        cell.setAttribute('aria-label', `Slot ${i}: ${value}`);
      }
      slot.append(cell, el('div', 'text-xs font-semibold text-[#61738b]', String(i)));
      slotsRow.append(slot);
      built.push(cell);
    }
    return built;
  }

  let cells = buildSlots();

  function refreshSlots(): void {
    cells = buildSlots();
    renderMeta();
  }

  /** Value drops from above into the slot with a soft bounce. */
  async function dropIn(index: number, text: string): Promise<void> {
    const cell = cells[index];
    if (!cell) return;
    markTarget(cell, true);
    setCell(index, text);
    cell.classList.remove('border-dashed');
    cell.classList.add('border-[#238265]', 'bg-[#d3f4e2]');
    await animate(cell, [
      { opacity: '0', transform: 'translateY(-28px) scale(0.85)' },
      { opacity: '1', transform: 'translateY(4px) scale(1.05)', offset: 0.7 },
      { opacity: '1', transform: 'translateY(0) scale(1)' },
    ], 450);
    await wait(180);
    markTarget(cell, false);
  }

  /** Value shrinks, flashes red, and vanishes — slot becomes empty. */
  async function fadeOut(index: number): Promise<void> {
    const cell = cells[index];
    if (!cell) return;
    markRemoved(cell, true);
    await animate(cell, [
      { opacity: '1', transform: 'scale(1)' },
      { opacity: '0', transform: 'scale(0.55)' },
    ], 380);
    setCell(index, '');
    cell.classList.remove('text-[#c23b3b]', 'border-[#c23b3b]', 'bg-[#ffe0e0]');
    await animate(cell, [{ opacity: '0' }, { opacity: '1' }], 160);
  }

  /** One step right: amber highlight slides into the next slot. */
  async function shiftRightOne(from: number): Promise<void> {
    const cell = cells[from];
    const text = cellText(from);
    if (!cell || text === '') return;
    markMoving(cell, true);
    const width = cell.getBoundingClientRect().width + 12;
    await animate(cell, [
      { transform: 'translateX(0)' },
      { transform: `translateX(${width}px) scale(1.06)` },
      { transform: `translateX(${width}px)` },
    ], 380);
    setCell(from + 1, text);
    setCell(from, '');
    await animate(cell, [
      { transform: `translateX(${width}px)` },
      { transform: 'translateX(0)' },
    ], 140);
    markMoving(cell, false);
    if (motionOk()) await wait(60);
  }

  /** One step left: amber highlight slides into the previous slot. */
  async function shiftLeftOne(from: number): Promise<void> {
    const cell = cells[from];
    const text = cellText(from);
    if (!cell || text === '') return;
    markMoving(cell, true);
    const width = cell.getBoundingClientRect().width + 12;
    await animate(cell, [
      { transform: 'translateX(0)' },
      { transform: `translateX(${-width}px) scale(1.06)` },
      { transform: `translateX(${-width}px)` },
    ], 380);
    setCell(from - 1, text);
    setCell(from, '');
    await animate(cell, [
      { transform: `translateX(${-width}px)` },
      { transform: 'translateX(0)' },
    ], 140);
    markMoving(cell, false);
    if (motionOk()) await wait(60);
  }

  async function runAppend(): Promise<void> {
    if (busy) return;
    const raw = valueInput.value.trim();
    if (raw === '') { log('Append needs a value (max 3 characters).'); return; }
    if (model.isFull) { log('Append blocked: array is full. Grow first.'); return; }
    setBusy(true);
    const at = model.size;
    await dropIn(at, raw);
    const result = model.append(raw);
    if (result.ok) {
      moves += 1;
      log(`Append ${raw} at index ${at}: 1 step (O(1))`);
    }
    renderMeta();
    setBusy(false);
  }

  async function runInsert(): Promise<void> {
    if (busy) return;
    const raw = valueInput.value.trim();
    if (raw === '') { log('Insert needs a value (max 3 characters).'); return; }
    const index = parseIndex(indexInput.value, model.size + 1);
    if (index === null) { log(`Insert index must be between 0 and ${model.size}.`); return; }
    if (model.isFull) { log('Insert blocked: array is full. Grow first.'); return; }
    setBusy(true);
    // Shift items right one-by-one (from the end), then drop the new value in.
    for (let i = model.size - 1; i >= index; i -= 1) {
      await shiftRightOne(i);
    }
    await dropIn(index, raw);
    const result = model.insert(index, raw);
    if (result.ok) {
      moves += result.moved + 1;
      if (result.moved > 0) {
        log(`Insert ${raw} at index ${index}: shifted ${result.moved} items, cost ${result.moved} moves (O(n))`);
      } else {
        log(`Insert ${raw} at index ${index}: 1 step (O(1))`);
      }
    }
    renderMeta();
    setBusy(false);
  }

  async function runDelete(): Promise<void> {
    if (busy) return;
    const index = parseIndex(indexInput.value, model.size);
    if (index === null) {
      log(`Delete index must be between 0 and ${Math.max(0, model.size - 1)}.`);
      return;
    }
    setBusy(true);
    const removed = cellText(index);
    // 1) The value at this index fades out and disappears.
    await fadeOut(index);
    // 2) Items on its right slide left one-by-one with an amber highlight.
    for (let i = index + 1; i < model.size; i += 1) {
      await shiftLeftOne(i);
    }
    const result = model.deleteAt(index);
    if (result.ok) {
      moves += Math.max(1, result.moved);
      if (result.moved > 0) {
        log(`Delete ${removed || '?'} at index ${index}: shifted ${result.moved} items, cost ${result.moved} moves (O(n))`);
      } else {
        log(`Delete ${removed || '?'} at index ${index}: 1 step (O(1))`);
      }
    }
    refreshSlots();
    setBusy(false);
  }

  async function runPop(): Promise<void> {
    if (busy) return;
    if (model.size === 0) { log('Pop on empty array: no steps.'); return; }
    setBusy(true);
    const at = model.size - 1;
    const popped = cellText(at);
    await fadeOut(at);
    const result = model.pop();
    if (result.ok) {
      moves += 1;
      log(`Pop ${popped || '?'}: 1 step (O(1))`);
    }
    refreshSlots();
    setBusy(false);
  }

  async function runReset(): Promise<void> {
    if (busy) return;
    setBusy(true);
    model.reset(INITIAL_CAPACITY, EXAMPLE_VALUES);
    moves = 0;
    logLines.length = 0;
    log(`Reset: example array [${EXAMPLE_VALUES.join(', ')}], capacity 5, moves 0.`);
    refreshSlots();
    setBusy(false);
  }

  async function runGrow(): Promise<void> {
    if (busy || !model.isFull) return;
    setBusy(true);
    const result = model.grow();
    if (result.ok) {
      const oldCount = result.copied;
      refreshSlots();
      for (let i = 0; i < oldCount; i += 1) {
        const cell = cells[i];
        if (!cell) continue;
        markMoving(cell, true);
        await animate(cell, [
          { transform: 'scale(1)' },
          { transform: 'scale(1.12)' },
          { transform: 'scale(1)' },
        ], 220);
        markMoving(cell, false);
      }
      moves += result.copied;
      log(`Grow: doubled capacity to ${result.capacity}, copied ${result.copied} items (O(n))`);
    }
    renderMeta();
    setBusy(false);
  }

  growBtn.addEventListener('click', () => { void runGrow(); });

  log(`Example array [${EXAMPLE_VALUES.join(', ')}] loaded. Try Delete at index 0 — value fades, then items slide left.`);
  renderMeta();

  return wrap;
}

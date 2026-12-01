// Stack model (LIFO). DOM below — top is drawn on the right for a vertical feel via labels.
export type StackOp = { ok: boolean; value?: string; size: number };

export class StackModel {
  private items: string[] = [];

  get size(): number { return this.items.length; }
  get empty(): boolean { return this.items.length === 0; }
  snapshot(): string[] { return this.items.slice(); }

  push(value: string): StackOp {
    this.items.push(value);
    return { ok: true, value, size: this.items.length };
  }

  pop(): StackOp {
    if (this.empty) return { ok: false, size: 0 };
    const value = this.items.pop() ?? '';
    return { ok: true, value, size: this.items.length };
  }

  peek(): StackOp {
    if (this.empty) return { ok: false, size: 0 };
    return { ok: true, value: this.items[this.items.length - 1], size: this.items.length };
  }

  clear(): void { this.items = []; }
  reset(seed: readonly string[]): void { this.items = seed.slice(); }
}

import { animate, chip, createVizShell, el, parseValue, vizButton, wait } from './vizKit';

const EXAMPLE = ['10', '20', '30'] as const;

export function stackVisualizer(): HTMLElement {
  const model = new StackModel();
  model.reset(EXAMPLE);
  let moves = 0;
  let busy = false;

  const shell = createVizShell('Stack visualizer (LIFO)');
  const { stage, meta, controls, valueInput, log, setBusy, registerBtn, wrap } = shell;
  shell.indexInput.parentElement?.remove();

  // Bottom of stack on the left → top on the right (push/pop from the right).
  const stackRow = el('div', 'flex items-end gap-2');
  stackRow.setAttribute('role', 'list');
  stackRow.setAttribute('aria-label', 'Stack items bottom to top');
  stage.append(stackRow);
  stage.append(el('p', 'text-xs text-[#61738b]', 'bottom → … → top  (push / pop at top)'));

  function build(): HTMLElement[] {
    stackRow.replaceChildren();
    const chips: HTMLElement[] = [];
    const values = model.snapshot();
    if (values.length === 0) {
      stackRow.append(el('span', 'rounded-lg border-2 border-dashed border-[#c5d0dc] px-4 py-3 text-sm text-[#61738b]', 'empty stack'));
      return chips;
    }
    values.forEach((value, i) => {
      const isTop = i === values.length - 1;
      const node = chip(value, isTop ? 'border-[#3375cb] bg-[#eaf2ff] shadow-md' : '');
      node.setAttribute('role', 'listitem');
      node.setAttribute('aria-label', `${isTop ? 'Top' : 'Item'} ${i}: ${value}`);
      stackRow.append(node);
      chips.push(node);
    });
    const topLabel = el('span', 'ml-1 self-center text-xs font-bold text-[#3375cb]', '← top');
    stackRow.append(topLabel);
    return chips;
  }

  let chips = build();

  function refresh(): void {
    chips = build();
    meta.textContent = `size ${model.size} · moves ${moves} · top: ${model.empty ? '—' : model.snapshot()[model.size - 1]}`;
  }

  async function runPush(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Push needs a value (max 3 characters).'); return; }
    setBusy(true); busy = true;
    const result = model.push(raw);
    refresh();
    const top = chips[chips.length - 1];
    if (top) {
      await animate(top, [
        { opacity: '0', transform: 'translateY(-26px) scale(0.85)' },
        { opacity: '1', transform: 'translateY(0) scale(1)' },
      ]);
    }
    if (result.ok) {
      moves += 1;
      log(`Push ${raw}: 1 step (O(1)), size ${result.size}`);
    }
    setBusy(false); busy = false;
  }

  async function runPop(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    if (model.empty) {
      log('Pop from empty stack: IndexError, 0 steps.');
      setBusy(false); busy = false;
      return;
    }
    const top = chips[chips.length - 1];
    const value = model.snapshot()[model.size - 1];
    if (top) {
      top.classList.add('bg-[#ffe0e0]', 'border-[#c23b3b]');
      await animate(top, [
        { opacity: '1', transform: 'scale(1)' },
        { opacity: '0', transform: 'translateY(-30px) scale(0.6)' },
      ], 380);
    }
    const result = model.pop();
    if (result.ok) {
      moves += 1;
      log(`Pop ${value}: 1 step (O(1)), new top ${model.empty ? '—' : model.snapshot()[model.size - 1]}`);
    }
    refresh();
    setBusy(false); busy = false;
  }

  async function runPeek(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    if (model.empty) {
      log('Peek on empty stack: no top value.');
      setBusy(false); busy = false;
      return;
    }
    const top = chips[chips.length - 1];
    if (top) {
      top.classList.add('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
      await wait(500);
      top.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
      top.classList.add('bg-[#eaf2ff]', 'border-[#3375cb]');
    }
    log(`Peek: top is ${model.snapshot()[model.size - 1]}, 0 steps (O(1))`);
    setBusy(false); busy = false;
  }

  async function runClear(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    const removed = model.size;
    if (removed === 0) {
      log('Clear: stack already empty.');
      setBusy(false); busy = false;
      return;
    }
    for (const node of chips) {
      node.classList.add('bg-[#ffe0e0]', 'border-[#c23b3b]');
      await animate(node, [
        { opacity: '1' },
        { opacity: '0', transform: 'scale(0.5)' },
      ], 280);
    }
    moves += removed;
    model.clear();
    log(`Clear: removed ${removed} items (O(n))`);
    refresh();
    setBusy(false); busy = false;
  }

  async function runReset(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    model.reset(EXAMPLE);
    moves = 0;
    log(`Reset: stack [${EXAMPLE.join(', ')}] (bottom → top)`);
    refresh();
    setBusy(false); busy = false;
  }

  for (const [label, fn] of [
    ['Push', runPush],
    ['Pop', runPop],
    ['Peek', runPeek],
    ['Clear', runClear],
    ['Reset', runReset],
  ] as const) {
    const btn = vizButton(label, fn);
    registerBtn(btn);
    controls.append(btn);
  }

  log(`Example stack [${EXAMPLE.join(', ')}] loaded. Push adds on the right; Pop removes the top.`);
  refresh();
  return wrap;
}

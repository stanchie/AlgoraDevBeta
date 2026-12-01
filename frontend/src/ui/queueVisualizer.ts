// Queue model (FIFO) — enqueue at tail, dequeue from head. DOM below.
export type QueueOp = { ok: boolean; value?: string; size: number };

export class QueueModel {
  private items: string[] = [];

  get size(): number { return this.items.length; }
  get empty(): boolean { return this.items.length === 0; }
  snapshot(): string[] { return this.items.slice(); }

  enqueue(value: string): QueueOp {
    this.items.push(value);
    return { ok: true, value, size: this.items.length };
  }

  dequeue(): QueueOp {
    if (this.empty) return { ok: false, size: 0 };
    const value = this.items.shift() ?? '';
    return { ok: true, value, size: this.items.length };
  }

  peekFront(): QueueOp {
    if (this.empty) return { ok: false, size: 0 };
    return { ok: true, value: this.items[0], size: this.items.length };
  }

  rotate(n: number): QueueOp {
    if (this.empty || n === 0) return { ok: !this.empty, size: this.size };
    const k = ((n % this.size) + this.size) % this.size;
    for (let i = 0; i < k; i += 1) {
      const first = this.items.shift();
      if (first !== undefined) this.items.push(first);
    }
    return { ok: true, size: this.items.length };
  }

  reset(seed: readonly string[]): void { this.items = seed.slice(); }
}

import { animate, chip, createVizShell, el, parseValue, vizButton, wait } from './vizKit';

const EXAMPLE = ['10', '20', '30'] as const;

export function queueVisualizer(): HTMLElement {
  const model = new QueueModel();
  model.reset(EXAMPLE);
  let moves = 0;
  let busy = false;

  const shell = createVizShell('Queue visualizer (FIFO)');
  const { stage, meta, controls, valueInput, log, setBusy, registerBtn, wrap } = shell;
  shell.indexInput.parentElement?.remove();

  const queueRow = el('div', 'flex flex-wrap items-center gap-2');
  queueRow.setAttribute('role', 'list');
  queueRow.setAttribute('aria-label', 'Queue front to back');
  stage.append(queueRow);
  stage.append(el('p', 'text-xs text-[#61738b]', 'front (dequeue) → … → back (enqueue)'));

  function build(): HTMLElement[] {
    queueRow.replaceChildren();
    const chips: HTMLElement[] = [];
    const values = model.snapshot();
    if (values.length === 0) {
      queueRow.append(el('span', 'rounded-lg border-2 border-dashed border-[#c5d0dc] px-4 py-3 text-sm text-[#61738b]', 'empty queue'));
      return chips;
    }
    values.forEach((value, i) => {
      const isFront = i === 0;
      const isBack = i === values.length - 1;
      const extra = isFront ? 'border-[#238265] bg-[#d3f4e2]' : isBack ? 'border-[#3375cb] bg-[#eaf2ff]' : '';
      const node = chip(value, extra);
      node.setAttribute('role', 'listitem');
      node.setAttribute('aria-label', `${isFront ? 'Front' : isBack ? 'Back' : 'Item'} ${i}: ${value}`);
      queueRow.append(node);
      chips.push(node);
    });
    queueRow.append(el('span', 'ml-1 self-center text-xs font-bold text-[#238265]', 'front ←'));
    queueRow.append(el('span', 'mr-1 self-center text-xs font-bold text-[#3375cb]', '→ back'));
    return chips;
  }

  let chips = build();

  function refresh(): void {
    chips = build();
    const values = model.snapshot();
    meta.textContent = `size ${model.size} · moves ${moves} · front: ${values[0] ?? '—'} · back: ${values[values.length - 1] ?? '—'}`;
  }

  async function runEnqueue(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Enqueue needs a value (max 3 characters).'); return; }
    setBusy(true); busy = true;
    const result = model.enqueue(raw);
    refresh();
    const back = chips[chips.length - 1];
    if (back) {
      await animate(back, [
        { opacity: '0', transform: 'translateX(26px) scale(0.85)' },
        { opacity: '1', transform: 'translateX(0) scale(1)' },
      ]);
    }
    if (result.ok) {
      moves += 1;
      log(`Enqueue ${raw}: 1 step (O(1)), size ${result.size}`);
    }
    setBusy(false); busy = false;
  }

  async function runDequeue(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    if (model.empty) {
      log('Dequeue on empty queue: nothing to remove.');
      setBusy(false); busy = false;
      return;
    }
    const front = chips[0];
    const value = model.snapshot()[0];
    if (front) {
      front.classList.add('bg-[#ffe0e0]', 'border-[#c23b3b]');
      await animate(front, [
        { opacity: '1', transform: 'translateX(0) scale(1)' },
        { opacity: '0', transform: 'translateX(-28px) scale(0.55)' },
      ], 380);
    }
    const result = model.dequeue();
    if (result.ok) {
      moves += 1;
      log(`Dequeue ${value}: 1 step (O(1)), new front ${model.empty ? '—' : model.snapshot()[0]}`);
    }
    refresh();
    setBusy(false); busy = false;
  }

  async function runPeek(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    if (model.empty) {
      log('Peek on empty queue: no front value.');
      setBusy(false); busy = false;
      return;
    }
    const front = chips[0];
    if (front) {
      front.classList.add('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
      await wait(500);
      front.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
      front.classList.add('bg-[#d3f4e2]', 'border-[#238265]');
    }
    log(`Peek front: ${model.snapshot()[0]}, 0 steps (O(1))`);
    setBusy(false); busy = false;
  }

  async function runRotate(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    if (model.empty) {
      log('Rotate on empty queue: no steps.');
      setBusy(false); busy = false;
      return;
    }
    const before = model.snapshot();
    for (const node of chips) {
      node.classList.add('bg-[#fff3bf]', 'border-[#e6a700]');
      await animate(node, [
        { transform: 'translateX(0)' },
        { transform: 'translateX(12px)' },
        { transform: 'translateX(0)' },
      ], 180);
      node.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]');
    }
    const result = model.rotate(1);
    refresh();
    moves += model.size;
    if (result.ok) log(`Rotate 1: front ${before[0]} moved to back (O(n) for n items)`);
    setBusy(false); busy = false;
  }

  async function runReset(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    model.reset(EXAMPLE);
    moves = 0;
    log(`Reset: queue [${EXAMPLE.join(', ')}] (front → back)`);
    refresh();
    setBusy(false); busy = false;
  }

  for (const [label, fn] of [
    ['Enqueue', runEnqueue],
    ['Dequeue', runDequeue],
    ['Peek front', runPeek],
    ['Rotate 1', runRotate],
    ['Reset', runReset],
  ] as const) {
    const btn = vizButton(label, fn);
    registerBtn(btn);
    controls.append(btn);
  }

  log(`Example queue [${EXAMPLE.join(', ')}] loaded. Enqueue adds at back; Dequeue removes front.`);
  refresh();
  return wrap;
}

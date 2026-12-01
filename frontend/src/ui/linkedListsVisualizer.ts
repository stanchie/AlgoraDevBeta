// Linked list model (values only — pointers implied by order). DOM below.
export type LinkedListOp = { ok: boolean; walked: number; found?: boolean };

export class LinkedListModel {
  private items: string[] = [];

  get size(): number { return this.items.length; }
  snapshot(): string[] { return this.items.slice(); }

  pushFront(value: string): LinkedListOp {
    this.items.unshift(value);
    return { ok: true, walked: 0 };
  }

  append(value: string): LinkedListOp {
    this.items.push(value);
    return { ok: true, walked: this.items.length - 1 };
  }

  insertAfter(index: number, value: string): LinkedListOp {
    if (index < 0 || index >= this.items.length) return { ok: false, walked: 0 };
    this.items.splice(index + 1, 0, value);
    return { ok: true, walked: index + 1 };
  }

  deleteAt(index: number): LinkedListOp {
    if (index < 0 || index >= this.items.length) return { ok: false, walked: 0 };
    this.items.splice(index, 1);
    return { ok: true, walked: index + 1 };
  }

  find(value: string): LinkedListOp {
    for (let i = 0; i < this.items.length; i += 1) {
      if (this.items[i] === value) return { ok: true, walked: i + 1, found: true };
    }
    return { ok: true, walked: this.items.length, found: false };
  }

  reverse(): LinkedListOp {
    this.items.reverse();
    return { ok: true, walked: this.items.length };
  }

  reset(seed: readonly string[]): void {
    this.items = seed.slice();
  }
}

import { animate, chip, createVizShell, el, motionOk, parseIndex, parseValue, vizButton, wait } from './vizKit';

const EXAMPLE = ['10', '20', '30'] as const;

export function linkedListsVisualizer(): HTMLElement {
  const model = new LinkedListModel();
  model.reset(EXAMPLE);
  let moves = 0;
  let busy = false;

  const shell = createVizShell('Linked list visualizer');
  const { stage, meta, controls, valueInput, indexInput, log, setBusy, registerBtn, wrap } = shell;

  const listRow = el('div', 'flex flex-wrap items-center gap-1');
  listRow.setAttribute('role', 'list');
  listRow.setAttribute('aria-label', 'Linked list nodes');
  stage.append(listRow);

  const arrowLegend = el('p', 'text-xs text-[#61738b]', 'head → node → node → null');
  stage.append(arrowLegend);

  function buildNodes(): HTMLElement[] {
    listRow.replaceChildren();
    const nodes: HTMLElement[] = [];
    const values = model.snapshot();
    if (values.length === 0) {
      listRow.append(el('span', 'rounded-lg border-2 border-dashed border-[#c5d0dc] px-3 py-2 text-sm text-[#61738b]', 'empty'));
      return nodes;
    }
    values.forEach((value, i) => {
      if (i > 0) listRow.append(el('span', 'px-1 font-mono text-lg text-[#9aa8b8]', '→'));
      const node = chip(value);
      node.setAttribute('role', 'listitem');
      node.setAttribute('aria-label', `Node ${i}: ${value}`);
      listRow.append(node);
      nodes.push(node);
    });
    listRow.append(el('span', 'px-1 font-mono text-lg text-[#9aa8b8]', '→'));
    listRow.append(el('span', 'text-sm font-semibold text-[#61738b]', 'null'));
    return nodes;
  }

  let nodes = buildNodes();

  function refresh(): void {
    nodes = buildNodes();
    meta.textContent = `length ${model.size} · moves ${moves}`;
  }

  function mark(node: HTMLElement | undefined, kind: 'move' | 'hit' | 'miss' | 'drop', on: boolean): void {
    if (!node) return;
    node.classList.toggle('bg-[#fff3bf]', on && kind === 'move');
    node.classList.toggle('border-[#e6a700]', on && kind === 'move');
    node.classList.toggle('shadow-md', on && kind === 'move');
    node.classList.toggle('bg-[#d3f4e2]', on && kind === 'hit');
    node.classList.toggle('border-[#238265]', on && kind === 'hit');
    node.classList.toggle('bg-[#ffe0e0]', on && kind === 'miss');
    node.classList.toggle('border-[#c23b3b]', on && kind === 'miss');
    node.classList.toggle('bg-[#eaf2ff]', on && kind === 'drop');
    node.classList.toggle('border-[#3375cb]', on && kind === 'drop');
    if (!on) {
      node.classList.remove(
        'bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md',
        'bg-[#d3f4e2]', 'border-[#238265]',
        'bg-[#ffe0e0]', 'border-[#c23b3b]',
        'bg-[#eaf2ff]', 'border-[#3375cb]',
      );
      node.classList.add('border-[#dfe6ee]', 'bg-white');
    }
  }

  async function walkTo(target: number): Promise<void> {
    for (let i = 0; i <= target && i < nodes.length; i += 1) {
      mark(nodes[i], 'move', true);
      await wait(220);
      mark(nodes[i], 'move', false);
      if (motionOk()) await wait(40);
    }
  }

  async function runPushFront(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Push front needs a value (max 3 characters).'); return; }
    setBusy(true); busy = true;
    const result = model.pushFront(raw);
    refresh();
    const head = nodes[0];
    if (head) {
      mark(head, 'drop', true);
      await animate(head, [
        { opacity: '0', transform: 'translateX(-24px) scale(0.85)' },
        { opacity: '1', transform: 'translateX(0) scale(1)' },
      ]);
      mark(head, 'drop', false);
    }
    if (result.ok) {
      moves += 1;
      log(`Push front ${raw}: 1 step (O(1))`);
    }
    refresh();
    setBusy(false); busy = false;
  }

  async function runAppend(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Append needs a value (max 3 characters).'); return; }
    setBusy(true); busy = true;
    const before = model.size;
    await walkTo(Math.max(0, before - 1));
    const result = model.append(raw);
    refresh();
    const tail = nodes[nodes.length - 1];
    if (tail) {
      mark(tail, 'drop', true);
      await animate(tail, [
        { opacity: '0', transform: 'translateX(24px) scale(0.85)' },
        { opacity: '1', transform: 'translateX(0) scale(1)' },
      ]);
      mark(tail, 'drop', false);
    }
    if (result.ok) {
      moves += result.walked + 1;
      log(`Append ${raw}: walked ${result.walked} nodes, cost ${result.walked + 1} steps (O(n))`);
    }
    refresh();
    setBusy(false); busy = false;
  }

  async function runInsertAfter(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Insert after needs a value (max 3 characters).'); return; }
    const index = parseIndex(indexInput.value, model.size);
    if (index === null) { log(`Index must be between 0 and ${Math.max(0, model.size - 1)}.`); return; }
    setBusy(true); busy = true;
    await walkTo(index);
    const result = model.insertAfter(index, raw);
    refresh();
    const node = nodes[index + 1];
    if (node) {
      mark(node, 'drop', true);
      await animate(node, [
        { opacity: '0', transform: 'translateY(-22px) scale(0.85)' },
        { opacity: '1', transform: 'translateY(0) scale(1)' },
      ]);
      mark(node, 'drop', false);
    }
    if (result.ok) {
      moves += result.walked + 1;
      log(`Insert ${raw} after index ${index}: walked ${result.walked} nodes (O(n))`);
    }
    refresh();
    setBusy(false); busy = false;
  }

  async function runDelete(): Promise<void> {
    if (busy) return;
    const index = parseIndex(indexInput.value, model.size);
    if (index === null) { log(`Delete index must be between 0 and ${Math.max(0, model.size - 1)}.`); return; }
    setBusy(true); busy = true;
    await walkTo(index);
    const node = nodes[index];
    const removed = model.snapshot()[index] ?? '?';
    if (node) {
      mark(node, 'miss', true);
      await animate(node, [
        { opacity: '1', transform: 'scale(1)' },
        { opacity: '0', transform: 'scale(0.5)' },
      ], 380);
    }
    const result = model.deleteAt(index);
    if (result.ok) {
      moves += result.walked;
      log(`Delete ${removed} at index ${index}: walked ${result.walked} nodes, unlinked (O(n))`);
    }
    refresh();
    setBusy(false); busy = false;
  }

  async function runFind(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Find needs a value (max 3 characters).'); return; }
    setBusy(true); busy = true;
    const result = model.find(raw);
    const values = model.snapshot();
    for (let i = 0; i < values.length; i += 1) {
      mark(nodes[i], 'move', true);
      await wait(200);
      if (values[i] === raw) {
        mark(nodes[i], 'move', false);
        mark(nodes[i], 'hit', true);
        await wait(280);
        mark(nodes[i], 'hit', false);
        break;
      }
      mark(nodes[i], 'move', false);
    }
    moves += result.walked;
    if (result.found) log(`Find ${raw}: hit after ${result.walked} steps (O(n))`);
    else log(`Find ${raw}: not found after ${result.walked} steps (O(n))`);
    setBusy(false); busy = false;
  }

  async function runReverse(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    for (const node of nodes) {
      mark(node, 'move', true);
      await animate(node, [
        { transform: 'translateX(0)' },
        { transform: 'translateY(-10px)' },
        { transform: 'translateX(0)' },
      ], 200);
      mark(node, 'move', false);
    }
    const result = model.reverse();
    refresh();
    moves += result.walked;
    log(`Reverse: relinked ${result.walked} nodes (O(n))`);
    setBusy(false); busy = false;
  }

  async function runReset(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    model.reset(EXAMPLE);
    moves = 0;
    log(`Reset: list [${EXAMPLE.join(', ')}]`);
    refresh();
    setBusy(false); busy = false;
  }

  for (const [label, fn] of [
    ['Push front', runPushFront],
    ['Append', runAppend],
    ['Insert after', runInsertAfter],
    ['Delete at index', runDelete],
    ['Find', runFind],
    ['Reverse', runReverse],
    ['Reset', runReset],
  ] as const) {
    const btn = vizButton(label, fn);
    registerBtn(btn);
    controls.append(btn);
  }

  log(`Example list [${EXAMPLE.join(', ')}] loaded. Walk the nodes, then push, append, or delete.`);
  refresh();
  return wrap;
}

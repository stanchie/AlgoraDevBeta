// Search & sort model. DOM below — linear/binary search + selection sort.
export type SearchSortOp = { ok: boolean; steps: number; found?: boolean; index?: number };

export class SearchSortModel {
  private items: number[] = [];

  get size(): number { return this.items.length; }
  snapshot(): number[] { return this.items.slice(); }

  /** Linear scan — O(n). */
  linearSearch(target: number): SearchSortOp {
    for (let i = 0; i < this.items.length; i += 1) {
      if (this.items[i] === target) return { ok: true, steps: i + 1, found: true, index: i };
    }
    return { ok: true, steps: this.items.length, found: false };
  }

  /** Binary search on a sorted list — O(log n). Returns comparison count. */
  binarySearch(target: number): SearchSortOp {
    let lo = 0;
    let hi = this.items.length - 1;
    let steps = 0;
    while (lo <= hi) {
      steps += 1;
      const mid = Math.floor((lo + hi) / 2);
      const value = this.items[mid];
      if (value === target) return { ok: true, steps, found: true, index: mid };
      if (value < target) lo = mid + 1;
      else hi = mid - 1;
    }
    return { ok: true, steps, found: false };
  }

  isSorted(): boolean {
    for (let i = 1; i < this.items.length; i += 1) {
      if (this.items[i - 1] > this.items[i]) return false;
    }
    return true;
  }

  /** Selection sort — O(n²). Returns one pass's swap info for animation. */
  selectionSortPass(start: number): { swapped: boolean; minIndex: number; a: number; b: number } {
    let minIndex = start;
    for (let i = start + 1; i < this.items.length; i += 1) {
      if (this.items[i] < this.items[minIndex]) minIndex = i;
    }
    const a = this.items[start];
    const b = this.items[minIndex];
    if (minIndex !== start) {
      this.items[start] = b;
      this.items[minIndex] = a;
      return { swapped: true, minIndex, a, b };
    }
    return { swapped: false, minIndex, a, b };
  }

  reset(seed: readonly number[]): void { this.items = seed.slice(); }
}

import { animate, createVizShell, el, parseValue, vizButton, wait } from './vizKit';

const EXAMPLE = [42, 17, 8, 33, 25] as const;

export function searchSortVisualizer(): HTMLElement {
  const model = new SearchSortModel();
  model.reset(EXAMPLE);
  let moves = 0;
  let busy = false;

  const shell = createVizShell('Search & sort visualizer');
  const { stage, meta, controls, valueInput, log, setBusy, registerBtn, wrap } = shell;
  shell.indexInput.parentElement?.remove();

  const listRow = el('div', 'flex flex-wrap items-center gap-2');
  listRow.setAttribute('role', 'list');
  listRow.setAttribute('aria-label', 'List values');
  stage.append(listRow);
  stage.append(el('p', 'text-xs text-[#61738b]', 'linear search: scan left → right · binary search: split mid · selection sort: pick min each pass'));

  function build(): HTMLElement[] {
    listRow.replaceChildren();
    const chips: HTMLElement[] = [];
    const values = model.snapshot();
    values.forEach((value, i) => {
      const node = el('div', 'flex h-12 min-w-14 items-center justify-center rounded-lg border-2 border-[#dfe6ee] bg-white px-3 font-mono text-base font-bold text-[#172b45] transition duration-300 motion-reduce:transition-none', String(value));
      node.setAttribute('role', 'listitem');
      node.setAttribute('aria-label', `Index ${i}: ${value}`);
      listRow.append(node);
      chips.push(node);
    });
    return chips;
  }

  let chips = build();

  function refresh(): void {
    chips = build();
    meta.textContent = `size ${model.size} · moves ${moves} · ${model.isSorted() ? 'sorted' : 'unsorted'}`;
  }

  async function runLinearSearch(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Search needs a value (max 3 characters).'); return; }
    const target = Number(raw);
    if (!Number.isFinite(target)) { log('Search needs a number.'); return; }
    setBusy(true); busy = true;
    const values = model.snapshot();
    let hit = false;
    for (let i = 0; i < values.length; i += 1) {
      const node = chips[i];
      if (!node) continue;
      node.classList.add('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
      await wait(220);
      if (values[i] === target) {
        node.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]');
        node.classList.add('bg-[#d3f4e2]', 'border-[#238265]');
        await wait(300);
        hit = true;
        moves += i + 1;
        log(`Linear search ${target}: found at index ${i}, cost ${i + 1} steps (O(n))`);
        break;
      }
      node.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
    }
    if (!hit) {
      moves += values.length;
      log(`Linear search ${target}: not found, scanned ${values.length} items (O(n))`);
    }
    refresh();
    setBusy(false); busy = false;
  }

  async function runBinarySearch(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Binary search needs a value (max 3 characters).'); return; }
    const target = Number(raw);
    if (!Number.isFinite(target)) { log('Binary search needs a number.'); return; }
    if (!model.isSorted()) {
      log('Binary search needs a sorted list — run Sort first.');
      return;
    }
    setBusy(true); busy = true;
    let lo = 0;
    let hi = model.size - 1;
    let steps = 0;
    let found = false;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      for (const node of chips) node.classList.remove('bg-[#eaf2ff]', 'border-[#3375cb]');
      const midNode = chips[mid];
      if (midNode) {
        midNode.classList.add('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
        await wait(280);
      }
      steps += 1;
      const value = model.snapshot()[mid];
      if (value === target) {
        if (midNode) {
          midNode.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]');
          midNode.classList.add('bg-[#d3f4e2]', 'border-[#238265]');
          await wait(300);
        }
        found = true;
        break;
      }
      if (midNode) midNode.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
      if (value < target) lo = mid + 1;
      else hi = mid - 1;
    }
    moves += steps;
    if (found) log(`Binary search ${target}: found after ${steps} comparisons (O(log n))`);
    else log(`Binary search ${target}: not found after ${steps} comparisons (O(log n))`);
    refresh();
    setBusy(false); busy = false;
  }

  async function runSelectionSort(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    const n = model.size;
    let totalSteps = 0;
    for (let start = 0; start < n - 1; start += 1) {
      // Highlight remaining unsorted region
      for (let i = start; i < n; i += 1) {
        chips[i]?.classList.add('bg-[#fff3bf]', 'border-[#e6a700]');
      }
      // Find min with a scan
      let minIndex = start;
      for (let i = start + 1; i < n; i += 1) {
        totalSteps += 1;
        chips[i]?.classList.add('shadow-md');
        await wait(140);
        chips[i]?.classList.remove('shadow-md');
        const values = model.snapshot();
        if (values[i] < values[minIndex]) {
          chips[minIndex]?.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]');
          minIndex = i;
          chips[minIndex]?.classList.add('bg-[#eaf2ff]', 'border-[#3375cb]');
        }
      }
      const pass = model.selectionSortPass(start);
      refresh();
      // Re-apply highlight classes after rebuild
      for (let i = 0; i < start; i += 1) chips[i]?.classList.add('bg-[#d3f4e2]', 'border-[#238265]');
      for (let i = start; i < n; i += 1) chips[i]?.classList.add('bg-[#fff3bf]', 'border-[#e6a700]');
      if (pass.swapped && chips[start] && chips[pass.minIndex]) {
        const a = chips[start];
        const b = chips[pass.minIndex];
        await animate(a, [
          { transform: 'translateX(0)' },
          { transform: 'translateX(28px)' },
          { transform: 'translateX(0)' },
        ], 320);
        await animate(b, [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-28px)' },
          { transform: 'translateX(0)' },
        ], 320);
        log(`Selection sort pass ${start + 1}: swapped ${pass.a} ↔ ${pass.b}`);
      } else {
        log(`Selection sort pass ${start + 1}: ${pass.a} already in place`);
      }
      chips[start]?.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]');
      chips[start]?.classList.add('bg-[#d3f4e2]', 'border-[#238265]');
      if (motionOkSafe()) await wait(80);
    }
    refresh();
    for (const node of chips) {
      node.classList.add('bg-[#d3f4e2]', 'border-[#238265]');
    }
    moves += totalSteps;
    log(`Selection sort complete: ${totalSteps} comparisons, O(n²)`);
    setBusy(false); busy = false;
  }

  function motionOkSafe(): boolean {
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    ['Linear search', runLinearSearch],
    ['Binary search', runBinarySearch],
    ['Selection sort', runSelectionSort],
    ['Reset', runReset],
  ] as const) {
    const btn = vizButton(label, fn);
    registerBtn(btn);
    controls.append(btn);
  }

  log(`Example list [${EXAMPLE.join(', ')}]. Try Linear search, Sort, then Binary search.`);
  refresh();
  return wrap;
}

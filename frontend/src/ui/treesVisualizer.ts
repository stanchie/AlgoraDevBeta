// Binary search tree model (values). DOM draws left/right children with edges below.
export type TreeOp = { ok: boolean; steps: number; found?: boolean; path: number[] };
export type TreeOrder = 'pre' | 'in' | 'post';

type TreeNode = { value: number; left: TreeNode | null; right: TreeNode | null };
type Placed = { value: number; x: number; y: number; depth: number };

export class BinarySearchTree {
  private root: TreeNode | null = null;
  private count = 0;

  get size(): number { return this.count; }

  insert(value: number): TreeOp {
    const path: number[] = [];
    if (!this.root) {
      this.root = { value, left: null, right: null };
      this.count = 1;
      return { ok: true, steps: 1, path };
    }
    let node = this.root;
    for (;;) {
      path.push(node.value);
      if (value === node.value) return { ok: false, steps: path.length, path };
      if (value < node.value) {
        if (!node.left) {
          node.left = { value, left: null, right: null };
          this.count += 1;
          return { ok: true, steps: path.length + 1, path };
        }
        node = node.left;
      } else {
        if (!node.right) {
          node.right = { value, left: null, right: null };
          this.count += 1;
          return { ok: true, steps: path.length + 1, path };
        }
        node = node.right;
      }
    }
  }

  contains(value: number): TreeOp {
    const path: number[] = [];
    let node = this.root;
    while (node) {
      path.push(node.value);
      if (value === node.value) return { ok: true, steps: path.length, found: true, path };
      node = value < node.value ? node.left : node.right;
    }
    return { ok: true, steps: path.length, found: false, path };
  }

  traverse(order: TreeOrder): number[] {
    const out: number[] = [];
    const walk = (n: TreeNode | null): void => {
      if (!n) return;
      if (order === 'pre') out.push(n.value);
      walk(n.left);
      if (order === 'in') out.push(n.value);
      walk(n.right);
      if (order === 'post') out.push(n.value);
    };
    walk(this.root);
    return out;
  }

  inorder(): number[] { return this.traverse('in'); }

  /** Pixel layout: x centers nodes across width, y by depth. */
  layout(width = 480): Array<Placed & { parent: number | null; side: 'left' | 'right' | 'root' }> {
    type Edge = { value: number; parent: number | null; side: 'left' | 'right' | 'root' };
    const rows: number[][] = [];
    const edges: Edge[] = [];
    const walk = (n: TreeNode | null, depth: number, slot: number, parent: number | null, side: 'left' | 'right' | 'root'): void => {
      if (!n) return;
      if (!rows[depth]) rows[depth] = [];
      rows[depth].push(n.value);
      edges.push({ value: n.value, parent, side });
      walk(n.left, depth + 1, slot * 2, n.value, 'left');
      walk(n.right, depth + 1, slot * 2 + 1, n.value, 'right');
      void slot;
    };
    walk(this.root, 0, 0, null, 'root');

    // Slot → x: in-order leaf slots give even spacing
    let slotCounter = 0;
    const slotX = new Map<number, number>();
    const assign = (n: TreeNode | null): number => {
      if (!n) return -1;
      if (!n.left && !n.right) {
        const x = slotCounter;
        slotCounter += 1;
        slotX.set(n.value, x);
        return x;
      }
      const lx = assign(n.left);
      const rx = assign(n.right);
      const x = (lx >= 0 && rx >= 0) ? (lx + rx) / 2 : (lx >= 0 ? lx + 0.5 : (rx >= 0 ? rx - 0.5 : slotCounter));
      if (lx < 0 && rx < 0) {
        const c = slotCounter;
        slotCounter += 1;
        slotX.set(n.value, c);
        return c;
      }
      slotX.set(n.value, x);
      return x;
    };
    assign(this.root);
    const maxSlot = Math.max(1, slotCounter - 1);
    const rowH = 72;
    const padX = 36;
    const usable = width - padX * 2;
    const placed: Array<Placed & { parent: number | null; side: 'left' | 'right' | 'root' }> = [];
    const depthMap = new Map<number, number>();
    const walk2 = (n: TreeNode | null, depth: number): void => {
      if (!n) return;
      const sx = slotX.get(n.value) ?? 0;
      const x = padX + (maxSlot === 0 ? usable / 2 : (sx / maxSlot) * usable);
      const y = 24 + depth * rowH;
      placed.push({ value: n.value, x, y, depth, parent: null, side: 'root' });
      depthMap.set(n.value, depth);
      walk2(n.left, depth + 1);
      walk2(n.right, depth + 1);
    };
    walk2(this.root, 0);
    for (const p of placed) {
      const edge = edges.find((e) => e.value === p.value);
      p.parent = edge?.parent ?? null;
      p.side = edge?.side ?? 'root';
    }
    return placed;
  }

  height(): number {
    const nodes = this.layout();
    if (nodes.length === 0) return 0;
    return Math.max(...nodes.map((n) => n.depth)) + 1;
  }

  reset(seed: readonly number[]): void {
    this.root = null;
    this.count = 0;
    for (const v of seed) this.insert(v);
  }
}

import { animate, createVizShell, el, parseValue, vizButton, wait } from './vizKit';

const EXAMPLE = [50, 30, 70, 20, 40] as const;
const NODE_R = 18;
const TREE_W = 480;

const ORDER_LABEL: Record<TreeOrder, string> = {
  pre: 'Preorder (root → left → right)',
  in: 'Inorder (left → root → right)',
  post: 'Postorder (left → right → root)',
};

export function treesVisualizer(): HTMLElement {
  const model = new BinarySearchTree();
  model.reset(EXAMPLE);
  let moves = 0;
  let busy = false;

  const shell = createVizShell('Binary search tree visualizer');
  const { stage, meta, controls, valueInput, log, setBusy, registerBtn, wrap } = shell;
  shell.indexInput.parentElement?.remove();

  const treeBox = el('div', 'relative mx-auto w-full max-w-lg overflow-hidden rounded-lg bg-[#f7fafc]');
  treeBox.style.height = '260px';
  treeBox.setAttribute('role', 'tree');
  treeBox.setAttribute('aria-label', 'Binary search tree with left and right children');
  stage.append(treeBox);

  const edgeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  edgeSvg.setAttribute('width', '100%');
  edgeSvg.setAttribute('height', '100%');
  edgeSvg.style.position = 'absolute';
  edgeSvg.style.inset = '0';
  edgeSvg.style.pointerEvents = 'none';
  treeBox.append(edgeSvg);

  const nodeLayer = el('div', 'absolute inset-0');
  treeBox.append(nodeLayer);

  const traversalOut = el('div', 'rounded-lg border border-[#dfe6ee] bg-[#f7fafc] px-3 py-2 font-mono text-sm text-[#172b45]');
  traversalOut.setAttribute('aria-live', 'polite');
  traversalOut.setAttribute('aria-label', 'Traversal result');
  traversalOut.textContent = 'Traversal: —';
  stage.append(traversalOut);

  const legend = el('p', 'text-xs text-[#61738b]', 'left child ↓ left · right child ↓ right · edges show parent → child');
  stage.append(legend);

  function build(): Map<number, HTMLElement> {
    nodeLayer.replaceChildren();
    edgeSvg.replaceChildren();
    const map = new Map<number, HTMLElement>();
    const placed = model.layout(TREE_W);
    if (placed.length === 0) {
      nodeLayer.append(el('p', 'absolute left-4 top-4 text-sm text-[#61738b]', 'empty tree'));
      return map;
    }
    const byValue = new Map(placed.map((p) => [p.value, p]));
    const boxW = treeBox.clientWidth || TREE_W;

    // Edges first (under nodes)
    for (const p of placed) {
      if (p.parent === null) continue;
      const parent = byValue.get(p.parent);
      if (!parent) continue;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      const scale = boxW / TREE_W;
      line.setAttribute('x1', String(parent.x * scale));
      line.setAttribute('y1', String(parent.y + NODE_R));
      line.setAttribute('x2', String(p.x * scale));
      line.setAttribute('y2', String(p.y - NODE_R));
      line.setAttribute('stroke', p.side === 'left' ? '#3375cb' : '#238265');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-linecap', 'round');
      edgeSvg.append(line);

      // Side label near midpoint
      const midX = ((parent.x + p.x) / 2) * scale;
      const midY = (parent.y + p.y) / 2;
      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      label.setAttribute('x', String(midX + (p.side === 'left' ? -18 : 6)));
      label.setAttribute('y', String(midY));
      label.setAttribute('fill', p.side === 'left' ? '#3375cb' : '#238265');
      label.setAttribute('font-size', '10');
      label.setAttribute('font-weight', '700');
      label.textContent = p.side === 'left' ? 'L' : 'R';
      edgeSvg.append(label);
    }

    const scale = boxW / TREE_W;
    for (const p of placed) {
      const node = el('div', 'absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#3375cb] bg-[#eaf2ff] font-mono text-sm font-bold text-[#172b45] transition duration-300 motion-reduce:transition-none', String(p.value));
      node.style.left = `${p.x * scale}px`;
      node.style.top = `${p.y}px`;
      node.setAttribute('role', 'treeitem');
      const sideBit = p.side === 'root' ? 'root' : `${p.side} child of ${p.parent ?? '?'}`;
      node.setAttribute('aria-label', `Node ${p.value}, ${sideBit}, depth ${p.depth}`);
      nodeLayer.append(node);
      map.set(p.value, node);
    }
    return map;
  }

  let nodeEls = build();

  function refresh(): void {
    nodeEls = build();
    meta.textContent = `size ${model.size} · moves ${moves} · height ${model.height()}`;
  }

  async function runInsert(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Insert needs a numeric value (max 3 characters).'); return; }
    const value = Number(raw);
    if (!Number.isFinite(value)) { log('Insert needs a number.'); return; }
    setBusy(true); busy = true;
    const probe = model.contains(value);
    for (const v of probe.path) {
      const node = nodeEls.get(v);
      if (node) {
        node.classList.add('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
        await wait(160);
        node.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
        node.classList.add('bg-[#eaf2ff]', 'border-[#3375cb]');
      }
    }
    const result = model.insert(value);
    refresh();
    const created = nodeEls.get(value);
    if (created) {
      await animate(created, [
        { opacity: '0', transform: 'translate(-50%, -50%) scale(0.4)' },
        { opacity: '1', transform: 'translate(-50%, -50%) scale(1.15)' },
        { opacity: '1', transform: 'translate(-50%, -50%) scale(1)' },
      ], 420);
      created.classList.add('bg-[#d3f4e2]', 'border-[#238265]');
      await wait(220);
      created.classList.remove('bg-[#d3f4e2]', 'border-[#238265]');
      created.classList.add('bg-[#eaf2ff]', 'border-[#3375cb]');
    }
    if (result.ok) {
      moves += result.steps;
      log(`Insert ${value}: compared ${result.path.length} nodes, cost ${result.steps} steps (O(log n) balanced)`);
    } else {
      log(`Insert ${value}: already in tree, no change`);
    }
    setBusy(false); busy = false;
  }

  async function runSearch(): Promise<void> {
    if (busy) return;
    const raw = parseValue(valueInput.value);
    if (!raw) { log('Search needs a numeric value (max 3 characters).'); return; }
    const value = Number(raw);
    if (!Number.isFinite(value)) { log('Search needs a number.'); return; }
    setBusy(true); busy = true;
    const result = model.contains(value);
    for (const v of result.path) {
      const node = nodeEls.get(v);
      if (node) {
        node.classList.add('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
        await wait(200);
        if (v === value && result.found) {
          node.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]');
          node.classList.add('bg-[#d3f4e2]', 'border-[#238265]');
          await wait(280);
          node.classList.remove('bg-[#d3f4e2]', 'border-[#238265]');
          node.classList.add('bg-[#eaf2ff]', 'border-[#3375cb]');
        } else {
          node.classList.remove('bg-[#fff3bf]', 'border-[#e6a700]', 'shadow-md');
        }
      }
    }
    moves += result.steps;
    if (result.found) log(`Search ${value}: found after ${result.steps} comparisons (O(log n) balanced)`);
    else log(`Search ${value}: not found after ${result.steps} comparisons (O(log n) balanced)`);
    setBusy(false); busy = false;
  }

  async function runTraversal(order: TreeOrder): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    const sequence = model.traverse(order);
    const visited: number[] = [];
    traversalOut.textContent = 'Traversal: …';
    // Slow enough to follow: hold each node green, pause between visits.
    for (const v of sequence) {
      const node = nodeEls.get(v);
      if (node) {
        node.classList.add('bg-[#d3f4e2]', 'border-[#238265]', 'shadow-md', 'scale-110');
        await wait(700);
        node.classList.remove('bg-[#d3f4e2]', 'border-[#238265]', 'shadow-md', 'scale-110');
        node.classList.add('bg-[#eaf2ff]', 'border-[#3375cb]');
        await wait(350);
      } else {
        await wait(400);
      }
      visited.push(v);
      traversalOut.textContent = `Traversal: [${visited.join(', ')}]`;
    }
    moves += sequence.length;
    const hint = order === 'in'
      ? 'sorted order for a BST'
      : order === 'pre'
        ? 'useful to copy the tree'
        : 'useful to delete the tree safely';
    log(`${ORDER_LABEL[order]}: [${sequence.join(', ')}] — ${hint} (O(n))`);
    traversalOut.textContent = `Traversal (${order}): [${sequence.join(', ')}]`;
    setBusy(false); busy = false;
  }

  async function runReset(): Promise<void> {
    if (busy) return;
    setBusy(true); busy = true;
    model.reset(EXAMPLE);
    moves = 0;
    traversalOut.textContent = 'Traversal: —';
    log(`Reset: tree from [${EXAMPLE.join(', ')}]`);
    refresh();
    setBusy(false); busy = false;
  }

  for (const [label, fn] of [
    ['Insert', runInsert],
    ['Search', runSearch],
    ['Preorder', () => runTraversal('pre')],
    ['Inorder', () => runTraversal('in')],
    ['Postorder', () => runTraversal('post')],
    ['Reset', runReset],
  ] as const) {
    const btn = vizButton(label, fn);
    registerBtn(btn);
    controls.append(btn);
  }

  log(`Example BST from [${EXAMPLE.join(', ')}]. Blue edges = left child, green = right child. Try Pre / In / Postorder.`);
  refresh();
  return wrap;
}

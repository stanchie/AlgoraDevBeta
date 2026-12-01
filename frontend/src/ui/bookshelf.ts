import { breadcrumb, getLastOpenedLesson, idForLesson, lessonById, lessonsForTopic, nextLesson, prevLesson, progress, setLastOpenedLesson, topicBySlug, topicProgress, type LessonId } from '../data/libraryData';
import { SHELF_ORDER } from '../data/topicMeta';
import { searchLibrary, type LibrarySuggestion } from '../data/searchLibrary';
import { Stack } from '../ds/Stack';
import { codeBox } from './codeBox';
import { arrayVisualizer } from './arrayVisualizer';
import { linkedListsVisualizer } from './linkedListsVisualizer';
import { stackVisualizer } from './stackVisualizer';
import { queueVisualizer } from './queueVisualizer';
import { treesVisualizer } from './treesVisualizer';
import { searchSortVisualizer } from './searchSortVisualizer';
import { playground } from './playground';
import { PLAYGROUND_STARTERS } from '../data/playgroundStarters';
import { clearAllPlaygroundDrafts, getPlaygroundDraft, setPlaygroundDraft } from '../data/playgroundStore';
import { cancelPython } from '../runner/pyRunner';
import { closeModal, showModal } from '../game/ui';
import { isGuestSession } from '../session';

export type NavState = { view: 'picker' | 'topic' | 'lesson'; topicSlug?: string; lessonId?: string; tab?: 'lessons' | 'toolbox' | 'playground' };

function topicVisualizer(slug: string): HTMLElement | undefined {
  if (slug === 'arrays') return arrayVisualizer();
  if (slug === 'linked-lists') return linkedListsVisualizer();
  if (slug === 'stack') return stackVisualizer();
  if (slug === 'queue') return queueVisualizer();
  if (slug === 'trees') return treesVisualizer();
  if (slug === 'searching-sorting') return searchSortVisualizer();
  return undefined;
}

const navigation = new Stack<NavState>();
let returnFocus: HTMLElement | null = null;
let activeTopicSlug: string | null = null;
let lastRenderedTopicTab: NavState['tab'] | null = null;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, classes = '', text?: string): HTMLElementTagNameMap[K] {
  const value = document.createElement(tag);
  if (classes) value.className = classes;
  if (text !== undefined) value.textContent = text;
  return value;
}

function button(text: string, classes: string, action: () => void, disabled = false): HTMLButtonElement {
  const value = node('button', classes, text);
  value.type = 'button';
  value.disabled = disabled;
  value.addEventListener('click', action);
  return value;
}

function codeBlock(code: string): HTMLElement {
  const pre = node('pre', 'max-w-full overflow-x-auto rounded-xl bg-[#101b2b] p-4 text-sm leading-6 text-[#eaf2ff]');
  const codeElement = node('code');
  codeElement.textContent = code;
  pre.append(codeElement);
  return pre;
}

function focusTarget(): HTMLElement | null {
  return returnFocus ?? document.querySelector<HTMLElement>('#game');
}

function onModalClose(): void {
  endPlaygroundSession();
  navigation.clear();
  lastRenderedTopicTab = null;
  focusTarget()?.focus({ preventScroll: true });
}

function activateTopic(slug: string): void {
  if (activeTopicSlug && activeTopicSlug !== slug) {
    cancelPython();
    // Another topic opens: the previous topic's in-memory draft is gone.
    clearAllPlaygroundDrafts();
  }
  activeTopicSlug = slug;
}

function endPlaygroundSession(): void {
  activeTopicSlug = null;
  cancelPython();
  // Topic or library closed: drafts live in memory only, so drop them here.
  clearAllPlaygroundDrafts();
}

export function closeLibraryPlayground(): void { endPlaygroundSession(); }

function renderNavigation(): void {
  const state = navigation.peek();
  if (!state) {
    closeModal();
    return;
  }
  const content = state.view === 'picker'
    ? pickerPage()
    : state.view === 'topic'
      ? topicPage(state.topicSlug ?? '', state.tab ?? 'lessons')
      : lessonPage(state.lessonId ?? '');
  if (!content) {
    back();
    return;
  }
  const title = state.view === 'topic'
    ? topicBySlug(state.topicSlug ?? '')?.title ?? 'Library'
    : state.view === 'lesson'
      ? lessonById(state.lessonId ?? '')?.title ?? 'Library'
      : 'Study library';
  showModal(title, content, { size: 'large', onClose: onModalClose });
  const previousTab = lastRenderedTopicTab;
  lastRenderedTopicTab = state.view === 'topic' ? state.tab ?? 'lessons' : null;
  if (state.view === 'topic' && state.tab === 'playground') {
    window.requestAnimationFrame(() => content.querySelector<HTMLTextAreaElement>('[data-playground-editor]')?.focus({ preventScroll: true }));
  } else if (state.view === 'topic' && previousTab === 'playground') {
    const tab = state.tab ?? 'lessons';
    window.requestAnimationFrame(() => content.querySelector<HTMLButtonElement>(`[data-topic-tab="${tab}"]`)?.focus({ preventScroll: true }));
  }
}

function push(state: NavState): void {
  if (state.topicSlug) activateTopic(state.topicSlug);
  navigation.push(state);
  renderNavigation();
}

function back(): void {
  navigation.pop();
  if (navigation.empty) {
    closeModal();
    return;
  }
  const nextTopic = navigation.peek()?.topicSlug;
  if (nextTopic && nextTopic !== activeTopicSlug) activateTopic(nextTopic);
  else if (!nextTopic && activeTopicSlug) endPlaygroundSession();
  renderNavigation();
}

export function handleLibraryEscape(): boolean {
  if (navigation.empty) return false;
  back();
  return true;
}

export function openTopicBySlug(slug: string): void {
  if (!topicBySlug(slug)) return;
  returnFocus = document.querySelector<HTMLElement>('#game');
  activateTopic(slug);
  navigation.clear();
  navigation.push({ view: 'topic', topicSlug: slug, tab: 'lessons' });
  renderNavigation();
}

function openLesson(id: LessonId): void {
  const lesson = lessonById(id);
  if (!lesson) return;
  setLastOpenedLesson(id);
  push({ view: 'lesson', topicSlug: lesson.topic_slug, lessonId: id });
}

function selectSuggestion(suggestion: LibrarySuggestion): void {
  if (suggestion.kind === 'topic') {
    push({ view: 'topic', topicSlug: suggestion.topicSlug, tab: 'lessons' });
    return;
  }
  const current = navigation.peek();
  if (current?.topicSlug !== suggestion.topicSlug) {
    push({ view: 'topic', topicSlug: suggestion.topicSlug, tab: 'lessons' });
  }
  if (suggestion.lessonId) openLesson(suggestion.lessonId);
}

export function openLibrarySuggestion(suggestion: LibrarySuggestion): void {
  if (navigation.empty && suggestion.kind === 'lesson') {
    push({ view: 'topic', topicSlug: suggestion.topicSlug, tab: 'lessons' });
  }
  selectSuggestion(suggestion);
}

export function createLibrarySearch(onSelect: (suggestion: LibrarySuggestion) => void): HTMLElement {
  const search = node('div', 'pointer-events-auto w-64 max-w-[min(70vw,24rem)] rounded-xl border border-[#dfe6ee] bg-white/95 p-2 shadow-lg');
  const label = node('label', 'mb-1 block px-2 text-xs font-semibold text-[#61738b]', 'Search library');
  const input = node('input', 'w-full rounded-lg border border-[#dfe6ee] bg-white px-3 py-2 text-sm text-[#172b45] outline-none focus:border-[#3375cb] focus:ring-2 focus:ring-[#3375cb]/20');
  input.type = 'search';
  input.placeholder = 'Topics or lessons';
  input.setAttribute('aria-label', 'Search library topics and lessons');
  const results = node('div', 'mt-1 max-h-64 space-y-1 overflow-y-auto');
  input.addEventListener('input', () => {
    results.replaceChildren();
    for (const result of searchLibrary(input.value)) {
      const resultButton = button('', 'block w-full rounded-lg px-3 py-2 text-left hover:bg-[#eaf2ff]', () => onSelect(result));
      resultButton.append(node('span', 'block truncate text-sm font-semibold text-[#172b45]', result.title));
      resultButton.append(node('span', 'block truncate text-xs text-[#61738b]', result.detail));
      results.append(resultButton);
    }
  });
  search.append(label, input, results);
  return search;
}

function crumbs(items: string[]): HTMLElement {
  const row = node('nav', 'flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#61738b]');
  row.setAttribute('aria-label', 'Breadcrumb');
  items.forEach((item, index) => {
    if (index) row.append(node('span', 'text-[#9aa8b8]', '›'));
    row.append(node('span', '', item));
  });
  return row;
}

function progressHeader(topicSlug: string): HTMLElement {
  const topic = topicBySlug(topicSlug);
  if (!topic) return node('div');
  const data = topicProgress(topicSlug);
  const wrap = node('div', 'space-y-1');
  wrap.append(node('p', 'text-xs leading-5 text-[#61738b]', topic.description));
  const meterRow = node('div', 'flex items-center gap-3');
  const meter = node('div', 'h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#eaf2ff]');
  const fill = node('div', 'h-full rounded-full bg-[#3375cb] transition-[width]');
  fill.style.width = `${data.percent}%`;
  meter.append(fill);
  meter.setAttribute('role', 'progressbar');
  meter.setAttribute('aria-valuenow', String(data.percent));
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', '100');
  meterRow.append(meter, node('span', 'shrink-0 text-xs font-semibold text-[#172b45]', `${data.read}/${data.total}`));
  wrap.append(meterRow);
  return wrap;
}

function pickerPage(): HTMLElement {
  const content = node('div', 'min-h-0 flex-1 overflow-y-auto space-y-4 pr-1');
  content.append(crumbs(['Library']));
  const search = createLibrarySearch(selectSuggestion);
  search.classList.remove('pointer-events-auto', 'w-64', 'max-w-[min(70vw,24rem)]', 'border', 'bg-white/95', 'p-2', 'shadow-lg');
  search.classList.add('w-full', 'max-w-none', 'border-0', 'bg-transparent', 'p-0', 'shadow-none');
  content.append(search);
  const grid = node('div', 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3');
  for (const slug of SHELF_ORDER) {
    const topic = topicBySlug(slug);
    if (!topic) continue;
    const data = topicProgress(slug);
    grid.append(button(`${topic.title} · ${data.read}/${data.total}`, 'rounded-xl border border-[#dfe6ee] bg-[#f7fafc] p-4 text-left text-base font-semibold text-[#172b45] hover:border-[#3375cb] hover:bg-[#eaf2ff] lg:text-lg', () => push({ view: 'topic', topicSlug: slug, tab: 'lessons' })));
  }
  content.append(grid);
  return content;
}

function topicTab(slug: string, tab: 'lessons' | 'toolbox' | 'playground', selected: 'lessons' | 'toolbox' | 'playground'): HTMLButtonElement {
  const isSelected = selected === tab;
  const value = button(
    tab === 'playground' ? 'Playground' : tab === 'toolbox' ? 'Toolbox' : 'Lessons',
    `border-b-2 px-4 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb] ${isSelected ? 'border-[#3375cb] text-[#3375cb]' : 'border-transparent text-[#61738b] hover:text-[#172b45]'}`,
    () => push({ view: 'topic', topicSlug: slug, tab }),
  );
  value.dataset.topicTab = tab;
  value.setAttribute('role', 'tab');
  value.setAttribute('aria-selected', String(isSelected));
  value.tabIndex = isSelected ? 0 : -1;
  return value;
}

function bindTablistArrows(tablist: HTMLElement): void {
  tablist.addEventListener('keydown', (event: KeyboardEvent) => {
    const tabs = [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const current = document.activeElement as HTMLButtonElement | null;
    const index = current ? tabs.indexOf(current) : -1;
    if (index === -1) return;
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    if (next === -1) return;
    event.preventDefault();
    const targetTab = tabs[next];
    const targetName = targetTab.dataset.topicTab;
    targetTab.click();
    if (targetName) {
      window.requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-topic-tab="${targetName}"]`)?.focus({ preventScroll: true }));
    }
  });
}

function openInPlayground(slug: string, code: string): HTMLElement {
  const wrap = node('div', 'mt-3');
  const open = button('Open in Playground', 'rounded-lg border border-[#3375cb] px-3 py-2 text-sm font-semibold text-[#3375cb] hover:bg-[#eaf2ff]', () => {
    const starter = PLAYGROUND_STARTERS[slug] ?? '';
    const current = getPlaygroundDraft(slug, starter);
    if (current !== starter) {
      confirmation.classList.remove('hidden');
      return;
    }
    setPlaygroundDraft(slug, code);
    push({ view: 'topic', topicSlug: slug, tab: 'playground' });
  });
  const confirmation = node('div', 'hidden mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-[#fff7d7] p-2 text-xs font-semibold text-[#624c15]');
  confirmation.append(node('span', '', 'Replace your current code?'));
  confirmation.append(button('Replace', 'rounded-md bg-[#3375cb] px-2 py-1 text-white', () => {
    setPlaygroundDraft(slug, code);
    push({ view: 'topic', topicSlug: slug, tab: 'playground' });
  }));
  confirmation.append(button('Cancel', 'rounded-md border border-[#d7c98e] px-2 py-1', () => confirmation.classList.add('hidden')));
  wrap.append(open, confirmation);
  return wrap;
}

function topicPage(slug: string, tab: 'lessons' | 'toolbox' | 'playground'): HTMLElement | undefined {
  const topic = topicBySlug(slug);
  if (!topic) return undefined;
  const content = node('div', 'flex min-h-0 flex-1 flex-col');
  const header = node('div', 'shrink-0 space-y-1.5 pb-0');
  header.append(crumbs(breadcrumb(slug)), progressHeader(slug));
  const tabBar = node('div', 'mt-2 flex gap-0 border-b border-[#dfe6ee]');
  tabBar.setAttribute('role', 'tablist');
  tabBar.append(topicTab(slug, 'lessons', tab), topicTab(slug, 'toolbox', tab), topicTab(slug, 'playground', tab));
  bindTablistArrows(tabBar);
  header.append(tabBar);

  const body = node('div', 'min-h-0 flex-1 overflow-y-auto pt-3 pr-1');
  if (tab === 'playground') {
    body.append(playground({ topicSlug: slug, ...(topic.methods_setup_code ? { setupCode: topic.methods_setup_code } : {}) }));
  } else if (tab === 'lessons') {
    const list = node('div', 'space-y-2');
    for (const lesson of lessonsForTopic(slug).toArray()) {
      const id = idForLesson(lesson);
      // Card: flex-row on lg (title+difficulty left, Open right), stacked on small
      const card = node('article', 'flex flex-col gap-1.5 rounded-xl border border-[#dfe6ee] bg-[#f7fafc] p-3');
      const topRow = node('div', 'flex flex-wrap items-start gap-2');
      const info = node('div', 'min-w-0 flex-1');
      const titleRow = node('div', 'flex flex-wrap items-center gap-2');
      titleRow.append(node('h3', 'text-sm font-semibold text-[#172b45]', lesson.title));
      titleRow.append(node('span', 'rounded-full bg-[#fff7d7] px-2 py-0.5 text-xs font-semibold text-[#826018]', lesson.difficulty));
      if (progress.isDone(slug, id)) titleRow.append(node('span', 'rounded-full bg-[#eaf6ef] px-2 py-0.5 text-xs font-semibold text-[#238265]', '✓ Done'));
      info.append(titleRow, node('p', 'mt-0.5 text-xs leading-5 text-[#61738b]', lesson.summary));
      topRow.append(info);
      // Open button: on lg sit beside (shrink-0), on small goes below
      const openBtn = button('Open lesson', 'shrink-0 rounded-lg bg-[#3375cb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2865b2] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb] hidden lg:block', () => openLesson(id));
      const openBtnSm = button('Open lesson', 'w-full rounded-lg bg-[#3375cb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2865b2] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb] lg:hidden', () => openLesson(id));
      topRow.append(openBtn);
      card.append(topRow, openBtnSm);
      list.append(card);
    }
    body.append(list);
  } else {
    if (topic.methods_setup_code) {
      const details = node('details', 'rounded-xl border border-[#dfe6ee] p-3');
      details.append(node('summary', 'cursor-pointer text-sm font-semibold text-[#172b45]', 'Starter code'));
      details.append(codeBlock(topic.methods_setup_code));
      body.append(details);
    }
    const cards = node('div', 'grid gap-3 xl:grid-cols-2');
    for (const method of topic.useful_methods) {
      const card = node('article', 'min-w-0 rounded-xl border border-[#dfe6ee] bg-[#f7fafc] p-4');
      card.append(node('h3', 'text-lg font-semibold text-[#172b45]', method.name));
      card.append(node('p', 'mt-1 font-mono text-xs text-[#3375cb] lg:text-sm', method.signature));
      card.append(node('p', 'mt-3 text-sm leading-6 text-[#61738b]', method.what_it_does));
      card.append(node('h4', 'mt-3 text-xs font-bold uppercase tracking-wide text-[#172b45]', 'Example'));
      card.append(codeBox({
        code: method.example_code,
        expectedOutput: method.expected_output,
        ...(topic.methods_setup_code ? { setupCode: topic.methods_setup_code } : {}),
      }));
      card.append(openInPlayground(slug, method.example_code));
      card.append(node('p', 'mt-2 text-sm leading-6 text-[#61738b]', method.why_this_output));
      card.append(node('p', 'mt-2 text-xs font-semibold text-[#3375cb]', `Cost: ${method.cost}`));
      card.append(node('p', 'mt-1 text-sm leading-6 text-[#61738b]', method.tip));
      cards.append(card);
    }
    body.append(cards);
  }
  content.append(header, body);
  return content;
}

function lessonTab(
  name: string,
  label: string,
  selected: string,
): HTMLButtonElement {
  const isSelected = selected === name;
  const btn = button(
    label,
    `border-b-2 px-4 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb] ${
      isSelected ? 'border-[#3375cb] text-[#3375cb]' : 'border-transparent text-[#61738b] hover:text-[#172b45]'
    }`,
    () => {},
  );
  btn.dataset.lessonTab = name;
  btn.setAttribute('role', 'tab');
  btn.setAttribute('aria-selected', String(isSelected));
  btn.tabIndex = isSelected ? 0 : -1;
  return btn;
}

function lessonPage(id: LessonId): HTMLElement | undefined {
  const lessonMaybe = lessonById(id);
  if (!lessonMaybe) return undefined;
  // Alias to a typed const so nested closures see the non-undefined type
  const lesson: NonNullable<typeof lessonMaybe> = lessonMaybe;
  const previous = prevLesson(id);
  const next = nextLesson(id);

  // ── Outer wrapper – flex column, no self-scroll (parent card scrolls nothing; body does)
  const wrap = node('div', 'flex min-h-0 flex-1 flex-col');

  // ── Sticky header ──────────────────────────────────────────────────────────
  const hdr = node('div', 'shrink-0 space-y-1.5');

  // Row 1: breadcrumb
  hdr.append(crumbs(breadcrumb(id)));

  // Row 2: difficulty + controls
  const controlRow = node('div', 'flex flex-wrap items-center gap-1.5');
  controlRow.append(
    node('span', 'rounded-full bg-[#fff7d7] px-2 py-0.5 text-xs font-semibold text-[#826018]', lesson.difficulty),
  );
  controlRow.append(
    button('← Prev', 'rounded-lg border border-[#dfe6ee] px-2.5 py-1 text-xs font-semibold text-[#3375cb] disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb]',
      () => { if (previous) openLesson(idForLesson(previous)); }, !previous),
    button('Next →', 'rounded-lg border border-[#dfe6ee] px-2.5 py-1 text-xs font-semibold text-[#3375cb] disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb]',
      () => { if (next) openLesson(idForLesson(next)); }, !next),
  );
  // spacer
  controlRow.append(node('span', 'flex-1'));
  controlRow.append(
    button('Back', 'rounded-lg border border-[#dfe6ee] px-2.5 py-1 text-xs font-semibold text-[#61738b] hover:bg-[#f7fafc] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb]', back),
    button('Close', 'rounded-lg border border-[#dfe6ee] px-2.5 py-1 text-xs font-semibold text-[#61738b] hover:bg-[#f7fafc] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb]', () => closeModal()),
  );
  const mark = button(
    progress.isDone(lesson.topic_slug, id) ? '✓ Read' : 'Mark as read',
    'rounded-lg bg-[#3375cb] px-2.5 py-1 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb]',
    () => {},
    progress.isDone(lesson.topic_slug, id),
  );
  mark.addEventListener('click', () => {
    if (isGuestSession()) {
      window.dispatchEvent(new Event('request-signin'));
      return;
    }
    // Points option (a): reading a lesson only records the Done checkmark in localStorage.
    // The HUD reads its value from the server, so nothing is added to gameState here.
    if (!progress.markDone(lesson.topic_slug, id)) return;
    mark.textContent = '✓ Read';
    mark.disabled = true;
  });
  controlRow.append(mark);
  hdr.append(controlRow);

  // ── Tab bar ────────────────────────────────────────────────────────────────
  let activeTab: 'learn' | 'examples' | 'summary' = 'learn';
  const tabBar = node('div', 'mt-1 flex gap-0 border-b border-[#dfe6ee]');
  tabBar.setAttribute('role', 'tablist');
  const tabLearn = lessonTab('learn', 'Learn', activeTab);
  const tabExamples = lessonTab('examples', 'Examples', activeTab);
  const tabSummary = lessonTab('summary', 'Summary', activeTab);
  tabBar.append(tabLearn, tabExamples, tabSummary);
  hdr.append(tabBar);
  wrap.append(hdr);

  // ── Scrollable body ────────────────────────────────────────────────────────
  const body = node('div', 'min-h-0 flex-1 overflow-y-auto pt-3 pr-1');
  wrap.append(body);

  // ── Tab: Learn ─────────────────────────────────────────────────────────────
  function buildLearnPanel(): HTMLElement {
    const panel = node('div', 'space-y-5');

    const sumSec = node('section', 'space-y-1');
    sumSec.append(node('p', 'text-sm leading-6 text-[#61738b]', lesson.summary));
    panel.append(sumSec);

    const what = node('section', 'space-y-2');
    what.append(node('h3', 'text-base font-bold text-[#172b45]', 'What is it'));
    what.append(node('p', 'text-sm leading-6 text-[#61738b]', lesson.what_is_it));
    const analogy = node('blockquote', 'rounded-xl border-l-4 border-[#3375cb] bg-[#eaf2ff] p-3 text-sm leading-6 text-[#172b45]');
    analogy.textContent = `Analogy: ${lesson.analogy}`;
    what.append(analogy);
    panel.append(what);

    const why = node('section', 'space-y-2');
    why.append(node('h3', 'text-base font-bold text-[#172b45]', 'Why we use it'));
    why.append(node('p', 'text-sm leading-6 text-[#61738b]', lesson.why_use_it));
    panel.append(why);

    const where = node('section', 'space-y-2');
    where.append(node('h3', 'text-base font-bold text-[#172b45]', 'Where it is used'));
    const whereList = node('ul', 'list-disc space-y-1 pl-6 text-sm leading-6 text-[#61738b]');
    for (const item of lesson.where_used) whereList.append(node('li', '', item));
    where.append(whereList);
    panel.append(where);

    const whenGrid = node('div', 'grid gap-3 md:grid-cols-2');
    for (const [title, values] of [['✓ When to use it', lesson.when_to_use], ['✗ When not to use it', lesson.when_not_to_use]] as const) {
      const sec = node('section', 'space-y-2 rounded-xl border border-[#dfe6ee] p-3');
      sec.append(node('h3', 'text-sm font-bold text-[#172b45]', title));
      const list = node('ul', 'list-disc space-y-1 pl-5 text-sm leading-6 text-[#61738b]');
      for (const item of values) list.append(node('li', '', item));
      sec.append(list);
      whenGrid.append(sec);
    }
    panel.append(whenGrid);
    return panel;
  }

  // ── Tab: Examples ──────────────────────────────────────────────────────────
  function buildExamplesPanel(): HTMLElement {
    const panel = node('div', 'space-y-3');
    const viz = topicVisualizer(lesson.topic_slug);
    if (viz) panel.append(viz);
    const examples = lesson.examples;
    if (!examples.length) {
      panel.append(node('p', 'text-sm text-[#61738b]', 'No examples.'));
      return panel;
    }
    let currentIndex = 0;

    // ── Stepper bar ───────────────────────────────────────────────────────────
    const stepRow = node('div', 'flex items-center gap-2');
    const prevEx = button('← Prev',
      'rounded-lg border border-[#dfe6ee] px-3 py-1.5 text-sm font-semibold text-[#3375cb] disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb]',
      () => { if (currentIndex > 0) { currentIndex--; renderExample(); } });
    const nextEx = button('Next →',
      'rounded-lg border border-[#dfe6ee] px-3 py-1.5 text-sm font-semibold text-[#3375cb] disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3375cb]',
      () => { if (currentIndex < examples.length - 1) { currentIndex++; renderExample(); } });
    const stepLabel = node('span', 'flex-1 text-center text-sm font-semibold text-[#172b45]');
    stepRow.append(prevEx, stepLabel, nextEx);
    stepRow.setAttribute('role', 'navigation');
    stepRow.setAttribute('aria-label', 'Example navigation');
    panel.append(stepRow);

    // ── Example card slot ─────────────────────────────────────────────────────
    const cardSlot = node('div', '');
    panel.append(cardSlot);

    function renderExample(): void {
      const example = examples[currentIndex];
      if (!example) return;
      stepLabel.textContent = `Example ${currentIndex + 1} of ${examples.length}`;
      prevEx.disabled = currentIndex === 0;
      nextEx.disabled = currentIndex === examples.length - 1;

      const card = node('article', 'space-y-4 rounded-xl border border-[#dfe6ee] bg-white p-4');

      // Title
      card.append(node('h4', 'text-base font-bold text-[#172b45]', example.title));

      // What to notice — callout style
      const notice = node('p', 'rounded-lg bg-[#eaf2ff] px-3 py-2 text-sm leading-6 text-[#172b45]');
      notice.textContent = example.what_to_notice;
      card.append(notice);

      // Full-width code editor + output
      card.append(codeBox({
        code: example.code,
        expectedOutput: example.expected_output,
      }));

      // Open in Playground
      card.append(openInPlayground(lesson.topic_slug, example.code));

      // ── Why this output ───────────────────────────────────────────────────
      const whySection = node('div', 'space-y-2');
      whySection.append(node('h5', 'text-sm font-bold text-[#172b45]', 'Why this output'));
      for (const item of example.output_explanation) {
        const row = node('div', 'rounded-lg border border-[#dfe6ee] bg-[#f7fafc] p-3 space-y-1');
        // Output line in its own pre block
        const codePre = node('pre', 'overflow-x-auto rounded bg-[#101b2b] px-3 py-1.5 font-mono text-xs text-[#eaf2ff]');
        codePre.textContent = item.shows;
        row.append(codePre);
        // Reason below — clearly separated
        const reason = node('p', 'text-sm leading-6 text-[#61738b]');
        reason.textContent = item.why;
        row.append(reason);
        whySection.append(row);
      }
      card.append(whySection);

      cardSlot.replaceChildren(card);
    }

    renderExample();
    return panel;
  }


  // ── Tab: Summary ───────────────────────────────────────────────────────────
  function buildSummaryPanel(): HTMLElement {
    const panel = node('div', 'space-y-5');

    const complexity = node('section', 'space-y-2');
    complexity.append(node('h3', 'text-base font-bold text-[#172b45]', 'Complexity'));
    const table = node('table', 'w-full border-collapse text-left text-sm');
    const hRow = node('tr', 'border-b border-[#dfe6ee]');
    hRow.append(node('th', 'px-3 py-2 font-semibold text-[#172b45]', 'Operation'), node('th', 'px-3 py-2 font-semibold text-[#172b45]', 'Cost'));
    const thead = node('thead'); thead.append(hRow); table.append(thead);
    const tbody = node('tbody');
    for (const item of lesson.complexity) {
      const row = node('tr', 'border-b border-[#dfe6ee]');
      row.append(node('td', 'px-3 py-2 text-[#61738b]', item.operation), node('td', 'px-3 py-2 font-mono text-[#3375cb]', item.time));
      tbody.append(row);
    }
    table.append(tbody); complexity.append(table); panel.append(complexity);

    const takeaways = node('section', 'space-y-2');
    takeaways.append(node('h3', 'text-base font-bold text-[#172b45]', 'Key takeaways'));
    const takeawayList = node('ul', 'list-disc space-y-1 pl-6 text-sm leading-6 text-[#61738b]');
    for (const item of lesson.key_takeaways) takeawayList.append(node('li', '', item));
    takeaways.append(takeawayList); panel.append(takeaways);

    const references = node('section', 'space-y-2');
    references.append(node('h3', 'text-base font-bold text-[#172b45]', 'References'));
    const refList = node('ul', 'space-y-2 text-sm leading-6');
    for (const reference of lesson.references) {
      const li = node('li');
      if (reference.url) {
        const link = node('a', 'font-semibold text-[#3375cb] underline', reference.title);
        link.href = reference.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        li.append(link);
      } else {
        li.append(node('span', 'font-semibold text-[#172b45]', reference.title));
      }
      li.append(document.createTextNode(` · ${reference.author} · ${reference.location}`));
      refList.append(li);
    }
    references.append(refList); panel.append(references);
    return panel;
  }

  // ── Tab switching ──────────────────────────────────────────────────────────
  function activateLessonTab(name: 'learn' | 'examples' | 'summary'): void {
    activeTab = name;
    for (const btn of [tabLearn, tabExamples, tabSummary]) {
      const isNow = btn.dataset.lessonTab === name;
      btn.setAttribute('aria-selected', String(isNow));
      btn.tabIndex = isNow ? 0 : -1;
      if (isNow) {
        btn.className = btn.className
          .replace('border-transparent text-[#61738b] hover:text-[#172b45]', '')
          .replace('border-[#3375cb] text-[#3375cb]', '') +
          ' border-[#3375cb] text-[#3375cb]';
      } else {
        btn.className = btn.className
          .replace('border-transparent text-[#61738b] hover:text-[#172b45]', '')
          .replace('border-[#3375cb] text-[#3375cb]', '') +
          ' border-transparent text-[#61738b] hover:text-[#172b45]';
      }
    }
    body.scrollTop = 0;
    if (name === 'learn') body.replaceChildren(buildLearnPanel());
    else if (name === 'examples') body.replaceChildren(buildExamplesPanel());
    else body.replaceChildren(buildSummaryPanel());
  }

  tabLearn.addEventListener('click', () => activateLessonTab('learn'));
  tabExamples.addEventListener('click', () => activateLessonTab('examples'));
  tabSummary.addEventListener('click', () => activateLessonTab('summary'));

  // Arrow-key navigation on the lesson tablist
  tabBar.addEventListener('keydown', (event: KeyboardEvent) => {
    const tabs = [tabLearn, tabExamples, tabSummary];
    const current = document.activeElement as HTMLElement | null;
    const index = current ? tabs.indexOf(current as HTMLButtonElement) : -1;
    if (index === -1) return;
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    if (next === -1) return;
    event.preventDefault();
    tabs[next].click();
    window.requestAnimationFrame(() => tabs[next].focus({ preventScroll: true }));
  });

  // Render initial tab
  activateLessonTab('learn');
  return wrap;
}


export function openStudyPanel(_seatId: string): void {
  returnFocus = document.querySelector<HTMLElement>('#game');
  navigation.clear();
  const lastLesson = getLastOpenedLesson();
  const initial = lastLesson
    ? { view: 'lesson' as const, topicSlug: lastLesson.topic_slug, lessonId: idForLesson(lastLesson) }
    : { view: 'picker' as const };
  if (initial.topicSlug) activateTopic(initial.topicSlug);
  navigation.push(initial);
  renderNavigation();
}

export function openTopicExplorer(): void {
  returnFocus = document.querySelector<HTMLElement>('#game');
  navigation.clear();
  navigation.push({ view: 'picker' });
  renderNavigation();
}

export function closeStudyPanel(): void { closeModal(); }

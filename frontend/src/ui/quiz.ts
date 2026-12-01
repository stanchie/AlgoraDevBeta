// The student Blackboard experience is intentionally a full-page view, not a classroom modal.
// It uses the existing question and submit APIs only: explanations are fetched by grading one
// answer at a time, which lets us show feedback immediately without changing the backend.
import {
  ApiError, createMyQuestion, createMyQuiz, deleteMyQuestion, deleteMyQuiz, getMixedQuestions, joinQuizByCode, shareMyQuiz, unshareMyQuiz,
  getMyQuizQuestions, getMyQuizzes, getQuestions, getTopics, renameMyQuiz, request, submitQuiz,
  updateMyQuestion,
} from '../api';
import type { MyQuestionDraft } from '../api';
import type { AdminQuestion, QuizQuestion, SubmitRequest, Topic } from '../types';
import { playError, playSuccess } from '../game/sound';
import { isGuestSession } from '../session';

export type QuizOptions = {
  onPointsChange?: (totalPoints: number) => void;
};

type Source = { kind: 'topic'; topic: Topic } | { kind: 'mixed' } | { kind: 'invited'; joinCode: string; title: string };
type StyleName = 'flashcards' | 'desk' | 'chalkboard';
type Graded = {
  correct: boolean;
  correctIndex: number;
  explanation: string;
  pointsAwarded: number;
  pointsEnabled: boolean;
};

const QUIZ_SIZE = 20;
const POINTS_PER_CORRECT = 10;
const LETTERS = 'ABCDEFG';
const ASSET_BASE = `${import.meta.env.BASE_URL}assets/`;

const styleStorageKey = 'algoraQuizStyle';

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (tag === 'img' && children.length > 0) {
    (node as HTMLImageElement).src = String(children[0]);
  } else {
    node.append(...children);
  }
  return node;
}

function button(label: string, className: string, onClick: () => void | Promise<void>): HTMLButtonElement {
  const node = h('button', className, label);
  node.type = 'button';
  node.addEventListener('click', () => { void onClick(); });
  return node;
}

function messageOf(err: unknown): string {
  if (err instanceof ApiError && err.status === 401) return 'Please log in to play the quiz.';
  return err instanceof Error ? err.message : String(err);
}

function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function bestStreak(correct: boolean[]): number {
  let best = 0;
  let run = 0;
  for (const value of correct) {
    run = value ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

type LeaderboardEntry = { rank: number; userId: number; username: string; score: number };
type Leaderboard = { top: LeaderboardEntry[]; me: LeaderboardEntry | null };
const getLeaderboard = (): Promise<Leaderboard> => request<Leaderboard>('GET', '/api/quiz/leaderboard');

export function startQuiz(options: QuizOptions = {}): void {
  if (document.querySelector('#quiz-page')) return;

  const savedStyle = localStorage.getItem(styleStorageKey);
  let style: StyleName = savedStyle === 'desk' || savedStyle === 'chalkboard' ? savedStyle : 'flashcards';
  let source: Source | null = null;
  let questions: QuizQuestion[] = [];
  let answers: Array<number | null> = [];
  let graded = new Map<number, Graded>();
  const skipped = new Set<number>();
  let index = 0;
  let selected: number | null = null;
  let startedAt = 0;
  let finishedMs = 0;
  let clock: HTMLElement | null = null;
  let ticker: number | undefined;
  let root: HTMLElement | null = null;
  let totalPoints = 0;
  let pendingQuestionTemplate: MyQuestionDraft | null = null;
  let roundId = 0;
  let roundActive = false;

  const oldHash = window.location.hash;
  if (window.location.hash !== '#quiz') {
    history.pushState({ quiz: true }, '', `${window.location.pathname}${window.location.search}#quiz`);
  }
  document.querySelector<HTMLElement>('#home')?.classList.add('quiz-page-hidden');

  const openHashHandler = (): void => {
    if (!window.location.hash.includes('quiz')) close();
  };
  window.addEventListener('popstate', openHashHandler);

  function close(): void {
    window.clearInterval(ticker);
    window.removeEventListener('popstate', openHashHandler);
    root?.remove();
    root = null;
    document.querySelector<HTMLElement>('#home')?.classList.remove('quiz-page-hidden');
    if (window.location.hash === '#quiz') {
      history.replaceState({}, '', `${window.location.pathname}${window.location.search}${oldHash === '#quiz' ? '' : oldHash}`);
    }
  }

  function exitQuiz(): void {
    if (!roundActive) {
      close();
      return;
    }

    const dialog = h('dialog', 'quiz-exit-dialog');
    const keepPlaying = button('Keep playing', 'quiz-secondary-button', () => dialog.close());
    const confirmExit = button('Exit quiz', 'quiz-primary-button', () => {
      dialog.close();
      roundId += 1;
      roundActive = false;
      window.clearInterval(ticker);
      clock = null;
      source = null;
      questions = [];
      answers = [];
      graded = new Map();
      skipped.clear();
      index = 0;
      selected = null;
      void showTopics();
    });
    dialog.setAttribute('aria-labelledby', 'quiz-exit-title');
    dialog.append(
      h('p', 'quiz-kicker', 'LEAVE QUIZ'),
      h('h2', 'quiz-exit-title', 'Are you sure you want to exit?'),
      h('p', 'quiz-exit-message', 'You’ll return to the quiz picker.'),
      h('div', 'quiz-exit-actions', keepPlaying, confirmExit),
    );
    dialog.addEventListener('close', () => {
      root?.querySelector<HTMLButtonElement>('.quiz-close')?.focus({ preventScroll: true });
    });
    root?.append(dialog);
    if (!dialog.isConnected) return;
    dialog.showModal();
    keepPlaying.focus({ preventScroll: true });
  }

  root = h('main', `quiz-page quiz-theme-${style}`);
  root.id = 'quiz-page';
  root.setAttribute('role', 'main');
  root.setAttribute('aria-label', 'Blackboard quiz');
  document.body.append(root);

  function setStyle(next: StyleName): void {
    style = next;
    localStorage.setItem(styleStorageKey, next);
    if (!root) return;
    root.className = `quiz-page quiz-theme-${style}`;
  }

  function stylePicker(compact = false): HTMLElement {
    const labels: Array<[StyleName, string]> = [
      ['flashcards', 'Study cards'],
      ['desk', 'Desk row'],
      ['chalkboard', 'Chalkboard'],
    ];
    const wrap = h('div', compact ? 'quiz-style-picker quiz-style-picker-compact' : 'quiz-style-picker');
    wrap.setAttribute('role', 'tablist');
    wrap.setAttribute('aria-label', 'Quiz style');
    for (const [value, label] of labels) {
      const item = h('button', `quiz-style-choice ${style === value ? 'is-active' : ''}`, label);
      item.type = 'button';
      item.setAttribute('role', 'tab');
      item.setAttribute('aria-selected', String(style === value));
      item.tabIndex = style === value ? 0 : -1;
      item.addEventListener('click', () => {
        setStyle(value);
        wrap.querySelectorAll<HTMLButtonElement>('.quiz-style-choice').forEach((node) => {
          const on = node === item;
          node.classList.toggle('is-active', on);
          node.setAttribute('aria-selected', String(on));
          node.tabIndex = on ? 0 : -1;
        });
        item.focus({ preventScroll: true });
      });
      wrap.append(item);
    }
    return wrap;
  }

  function header(title: string, eyebrow = 'BLACKBOARD QUIZ'): HTMLElement {
    const closeButton = h('button', 'quiz-close', '×');
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Exit quiz');
    closeButton.title = 'Exit quiz';
    closeButton.addEventListener('click', exitQuiz);

    const top = h('div', 'quiz-topbar',
      h('div', 'quiz-brand',
        h('span', 'quiz-brand-mark', 'A'),
        h('div', 'quiz-brand-copy',
          h('p', 'quiz-eyebrow', eyebrow),
          h('h1', 'quiz-page-title', title))),
      h('div', 'quiz-top-actions',
        h('span', 'quiz-points-pill', isGuestSession() ? 'Guest' : `★ ${totalPoints || document.querySelector<HTMLElement>('[data-points]')?.textContent?.replace('Points: ', '') || '0'} pts`),
        closeButton));
    return top;
  }

  function render(...nodes: Node[]): void {
    if (!root) return;
    // Bookshelf parity: fixed header + one scroll body; focus the primary control.
    const head = nodes[0];
    const rest = nodes.slice(1);
    root.replaceChildren();
    if (head) root.append(head);
    const scroll = h('div', 'quiz-scroll');
    scroll.append(...rest);
    root.append(scroll);
    window.requestAnimationFrame(() => {
      const target = scroll.querySelector<HTMLElement>(
        'button.quiz-primary-button:not(:disabled), button.quiz-check-button:not(:disabled), button.quiz-start-button:not(:disabled), button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]',
      );
      target?.focus({ preventScroll: true });
    });
  }

  function startClock(): void {
    startedAt = Date.now();
    finishedMs = 0;
    window.clearInterval(ticker);
    ticker = window.setInterval(() => {
      if (!root?.isConnected) {
        window.clearInterval(ticker);
        return;
      }
      if (clock) clock.textContent = formatTime(Date.now() - startedAt);
    }, 1000);
  }

  async function showTopics(): Promise<void> {
    render(header('Choose your study round'), h('div', 'quiz-loading', h('span', 'quiz-loader'), h('p', '', 'Loading classroom topics…')));
    try {
      const topics = await getTopics();
      const myQuizzes = isGuestSession() ? [] : await getMyQuizzes();
      let selectedSource: Source | null = null;

      const topicGrid = h('div', 'quiz-topic-grid');
      const choices: Array<{ label: string; description: string; source: Source }> = [
        { label: 'Mixed review', description: 'A little of every topic', source: { kind: 'mixed' } },
        ...topics.filter((topic) => topic.ownerId === null).map((topic) => ({
          label: topic.title,
          description: 'Official classroom topic',
          source: { kind: 'topic', topic } as Source,
        })),
      ];

      const start = button('Enter the quiz', 'quiz-primary-button quiz-start-button', () => {
        if (selectedSource) void begin(selectedSource);
      });
      start.disabled = true;

      choices.forEach((choice, choiceIndex) => {
        const card = h('button', `quiz-topic-card ${choiceIndex === 0 ? 'quiz-topic-mixed' : ''}`);
        card.type = 'button';
        card.append(
          h('span', 'quiz-topic-number', String(choiceIndex + 1).padStart(2, '0')),
          h('span', 'quiz-topic-copy',
            h('strong', '', choice.label),
            h('span', '', choice.description)),
          h('span', 'quiz-topic-arrow', '→'),
        );
        card.addEventListener('click', () => {
          selectedSource = choice.source;
          topicGrid.querySelectorAll('.quiz-topic-card').forEach((node) => node.classList.remove('is-selected'));
          card.classList.add('is-selected');
          start.disabled = false;
        });
        topicGrid.append(card);
      });

      const joinCodeInput = h('input', 'quiz-field quiz-join-code');
      joinCodeInput.maxLength = 6;
      joinCodeInput.placeholder = 'Enter 6-character code';
      joinCodeInput.setAttribute('aria-label', 'Quiz join code');
      joinCodeInput.autocomplete = 'off';
      const joinError = h('p', 'quiz-form-error');
      const joinButton = button('Join quiz', 'quiz-secondary-button', async () => {
        const code = joinCodeInput.value.trim().toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(code)) { joinError.textContent = 'Enter a 6-character code.'; return; }
        joinButton.disabled = true;
        const joiningRoundId = ++roundId;
        try {
          const joined = await joinQuizByCode(code);
          if (joiningRoundId !== roundId || !root?.isConnected) return;
          source = { kind: 'invited', joinCode: code, title: joined.quiz.title };
          questions = joined.questions;
          if (!questions.length) { joinError.textContent = 'This shared quiz has no questions yet.'; joinButton.disabled = false; return; }
          answers = questions.map(() => null); graded = new Map(); skipped.clear(); index = 0; selected = null;
          roundActive = true;
          startClock(); showQuestion();
        } catch (err) {
          if (joiningRoundId !== roundId) return;
          joinError.textContent = messageOf(err); joinButton.disabled = false;
        }
      });

      const savedHeading = h('div', 'quiz-saved-heading',
        h('div', '', h('p', 'quiz-kicker', 'YOUR STUDY SETS'), h('h3', '', 'Saved quizzes')),
        isGuestSession()
          ? button('Sign in to save points', 'quiz-primary-button quiz-create-button', () => { window.dispatchEvent(new Event('request-signin')); })
          : button('+ Create a quiz', 'quiz-primary-button quiz-create-button', () => { showMyQuizPage(); }));
      const savedList = h('div', 'quiz-saved-list');
      if (myQuizzes.length === 0) {
        savedList.append(h('p', 'quiz-saved-empty', 'Make a quiz of your own and it will stay here for next time.'));
      }
      myQuizzes.forEach((quiz) => {
        const topic = topics.find((item) => item.id === quiz.id);
        if (!topic) return;
        const row = h('div', 'quiz-saved-row');
        const play = h('button', 'quiz-saved-play');
        play.type = 'button';
        play.append(
          h('span', 'quiz-saved-icon', '✎'),
          h('span', 'quiz-topic-copy',
            h('strong', '', quiz.title),
            h('span', '', `${quiz.questionCount} ${quiz.questionCount === 1 ? 'question' : 'questions'} · Practice only`)),
          h('span', 'quiz-topic-arrow', '→'),
        );
        play.addEventListener('click', () => {
          selectedSource = { kind: 'topic', topic };
          topicGrid.querySelectorAll('.quiz-topic-card').forEach((node) => node.classList.remove('is-selected'));
          savedList.querySelectorAll('.quiz-saved-play').forEach((node) => node.classList.remove('is-selected'));
          play.classList.add('is-selected');
          start.disabled = false;
        });
        const actions = h('div', 'quiz-saved-actions',
          button('Edit', 'quiz-small-button', () => { void showMyQuizPage(quiz.id); }),
          button('Delete', 'quiz-small-button quiz-small-danger', async () => {
            if (!window.confirm(`Delete “${quiz.title}” and its questions? This cannot be undone.`)) return;
            try {
              await deleteMyQuiz(quiz.id);
              void showTopics();
            } catch (err) {
              render(header('Saved quizzes'), showError(err, () => { void showTopics(); }));
            }
          }));
        row.append(play, actions);
        savedList.append(row);
      });

      render(
        header('Choose your study round'),
        h('div', 'quiz-topic-layout',
          h('aside', 'quiz-topic-art',
            h('img', 'quiz-artboard', `${ASSET_BASE}blackboard.svg`),
            h('img', 'quiz-artdesk', `${ASSET_BASE}desk-upper-left.svg`),
            h('img', 'quiz-artplayer', `${ASSET_BASE}player.svg`),
            h('div', 'quiz-art-caption', h('span', '', 'TODAY’S GOAL'), h('strong', '', 'One answer at a time'))),
          h('section', 'quiz-topic-panel',
            h('div', 'quiz-panel-heading',
              h('div', '', h('p', 'quiz-kicker', 'PICK A TOPIC'), h('h2', '', 'What will you practice?')),
              stylePicker()),
            topicGrid,
            h('section', 'quiz-join-panel', h('div', '', h('p', 'quiz-kicker', 'PLAY TOGETHER'), h('strong', '', 'Join with a code')), h('div', 'quiz-join-controls', joinCodeInput, joinButton), joinError),
            savedHeading,
            savedList,
            h('div', 'quiz-topic-footer',
              h('p', 'quiz-topic-meta', `Up to ${QUIZ_SIZE} questions · ${POINTS_PER_CORRECT} points per unique correct answer`),
              start))),
      );
    } catch (err) {
      render(header('Choose your study round'), showError(err, () => { void showTopics(); }));
    }
  }

  function showMyQuizPage(quizId?: number): void {
    if (quizId === undefined) {
      const titleInput = h('input', 'quiz-field');
      titleInput.type = 'text';
      titleInput.maxLength = 100;
      titleInput.placeholder = 'e.g. Fractions and fun facts';
      titleInput.setAttribute('aria-label', 'Quiz title');
      const error = h('p', 'quiz-form-error');
      const create = button('Create study set', 'quiz-primary-button', async () => {
        const title = titleInput.value.trim();
        if (!title) {
          error.textContent = 'Give your quiz a title first.';
          return;
        }
        create.disabled = true;
        try {
          const quiz = await createMyQuiz(title);
          if (pendingQuestionTemplate) {
            await createMyQuestion(quiz.id, pendingQuestionTemplate);
            pendingQuestionTemplate = null;
          }
          void showMyQuizPage(quiz.id);
        } catch (err) {
          error.textContent = messageOf(err);
          create.disabled = false;
        }
      });
      render(
        header('Create your own quiz', 'QUIZ MAKER'),
        h('section', 'quiz-maker-page',
          h('button', 'quiz-back-link', '← Back to topics'),
          h('div', 'quiz-maker-card',
            h('span', 'quiz-maker-illustration', '✎'),
            h('p', 'quiz-kicker', 'YOUR CLASS, YOUR QUESTIONS'),
            h('h2', '', 'Start a new study set'),
            h('p', 'quiz-maker-description', 'Name your quiz, then add questions, answer choices, and explanations. Your set is private and will be saved in your topic list.'),
            h('div', 'quiz-template-grid', ...[
              { icon: '☷', name: 'Multiple choice', desc: 'A question with a few possible answers.', draft: { text: 'Which statement is true?', options: ['Choice A', 'Choice B', 'Choice C', 'Choice D'], answerIndex: 0, explanation: 'Explain why the selected answer is correct.' } },
              { icon: '✓', name: 'True or false', desc: 'A quick check with two clear choices.', draft: { text: 'This statement is true.', options: ['True', 'False'], answerIndex: 0, explanation: 'Explain why this statement is true or false.' } },
              { icon: '⌘', name: 'Predict the output', desc: 'Ask what a short code snippet prints.', draft: { text: 'What does this code print?\n\nvalues = [3, 6, 9]\nprint(values[1])', options: ['3', '6', '9'], answerIndex: 1, explanation: 'Python lists use zero-based indexing.' } },
              { icon: '＿', name: 'Fill in the blank', desc: 'Turn a key term into a recall question.', draft: { text: 'Complete the sentence: A ______ stores items in order.', options: ['list', 'loop', 'function'], answerIndex: 0, explanation: 'A list stores an ordered collection of items.' } },
            ].map((template) => {
              const card = h('button', 'quiz-template-card', h('span', 'quiz-template-icon', template.icon), h('strong', '', template.name), h('span', '', template.desc), h('em', '', 'Use template'));
              card.type = 'button';
              card.addEventListener('click', () => {
                pendingQuestionTemplate = template.draft;
                root?.querySelectorAll('.quiz-template-card').forEach((node) => node.classList.remove('is-selected'));
                card.classList.add('is-selected');
              });
              return card;
            })),
            h('label', 'quiz-field-label', 'Quiz title'),
            titleInput,
            error,
            h('div', 'quiz-maker-actions',
              button('Cancel', 'quiz-secondary-button', () => { void showTopics(); }),
              create))),
      );
      root?.querySelector('.quiz-back-link')?.addEventListener('click', () => { void showTopics(); });
      return;
    }

    render(header('My study set', 'QUIZ MAKER'), h('div', 'quiz-loading', h('span', 'quiz-loader'), h('p', '', 'Opening your saved questions…')));
    void getMyQuizQuestions(quizId).then(({ quiz, questions }) => {
      if (!root?.isConnected) return;
      const titleInput = h('input', 'quiz-field');
      titleInput.type = 'text';
      titleInput.maxLength = 100;
      titleInput.value = quiz.title;
      titleInput.setAttribute('aria-label', 'Quiz title');
      const titleError = h('p', 'quiz-form-error');
      const saveTitle = button('Save title', 'quiz-secondary-button', async () => {
        try {
          await renameMyQuiz(quizId, titleInput.value.trim());
          titleError.textContent = 'Title saved.';
          titleError.classList.add('is-success');
        } catch (err) {
          titleError.textContent = messageOf(err);
          titleError.classList.remove('is-success');
        }
      });

      const questionList = h('div', 'quiz-maker-question-list');
      const shareStatus = h('p', 'quiz-form-error');
      const shareButton = button('Create join code', 'quiz-secondary-button', async () => {
        shareButton.disabled = true;
        try {
          const shared = await shareMyQuiz(quizId);
          shareButton.disabled = true;
          shareStatus.textContent = `Share code: ${shared.joinCode}`;
          shareStatus.classList.add('is-success');
          const copy = button('Copy code', 'quiz-small-button', async () => {
            await navigator.clipboard.writeText(shared.joinCode);
            copy.textContent = 'Copied!';
            copy.classList.add('quiz-copy-success');
          });
          const stop = button('Stop sharing', 'quiz-small-button quiz-small-danger', async () => {
            await unshareMyQuiz(quizId);
            shareStatus.textContent = 'Sharing turned off.';
            shareStatus.classList.remove('is-success');
            shareButton.disabled = false;
            copy.remove(); stop.remove();
          });
          shareStatus.after(copy, stop);
        } catch (err) { shareStatus.textContent = messageOf(err); shareButton.disabled = false; }
      });
      if (questions.length === 0) {
        questionList.append(h('p', 'quiz-saved-empty', 'No questions yet. Add the first one to make this playable.'));
      }
      questions.forEach((question, questionIndex) => {
        const item = h('article', 'quiz-maker-question');
        item.append(
          h('div', 'quiz-maker-question-copy',
            h('span', 'quiz-maker-question-index', `QUESTION ${questionIndex + 1}`),
            h('strong', '', question.text),
            h('span', '', `${question.options.length} choices · Answer ${String.fromCharCode(65 + question.answerIndex)}`)),
          h('div', 'quiz-saved-actions',
            button('Edit', 'quiz-small-button', () => { showMyQuestionForm(quizId, question); }),
            button('Delete', 'quiz-small-button quiz-small-danger', async () => {
              if (!window.confirm('Delete this question?')) return;
              try {
                await deleteMyQuestion(question.id);
                void showMyQuizPage(quizId);
              } catch (err) {
                render(header('My study set', 'QUIZ MAKER'), showError(err, () => { void showMyQuizPage(quizId); }));
              }
            })),
        );
        questionList.append(item);
      });

      render(
        header(quiz.title, 'QUIZ MAKER'),
        h('section', 'quiz-maker-page',
          h('button', 'quiz-back-link', '← Back to topics'),
          h('div', 'quiz-maker-content',
            h('div', 'quiz-maker-title-row',
              h('div', '', h('p', 'quiz-kicker', 'PRIVATE STUDY SET'), h('h2', '', 'Build your quiz')),
              h('span', 'quiz-maker-count', `${questions.length}/50 questions`)),
            h('div', 'quiz-rename-row', titleInput, saveTitle),
            titleError,
            h('div', 'quiz-share-row', h('div', '', h('strong', '', 'Invite classmates'), h('p', '', 'Anyone with the code can practice. Invited play earns no points.')), shareButton),
            shareStatus,
            h('div', 'quiz-maker-section-heading',
              h('h3', '', 'Your questions'),
              button('+ Add question', 'quiz-primary-button', () => { showMyQuestionForm(quizId); })),
            questionList)),
      );
      root?.querySelector('.quiz-back-link')?.addEventListener('click', () => { void showTopics(); });
    }).catch((err: unknown) => {
      if (root?.isConnected) render(header('My study set', 'QUIZ MAKER'), showError(err, () => { void showMyQuizPage(quizId); }));
    });
  }

  function showMyQuestionForm(quizId: number, existing?: AdminQuestion): void {
    const text = h('textarea', 'quiz-field quiz-textarea');
    text.maxLength = 500;
    text.rows = 3;
    text.placeholder = 'Write a question';
    text.value = existing?.text ?? '';

    const explanation = h('textarea', 'quiz-field quiz-textarea');
    explanation.maxLength = 1000;
    explanation.rows = 3;
    explanation.placeholder = 'Explain why the correct answer is right (optional)';
    explanation.value = existing?.explanation ?? '';

    const answerChoices = existing ? [...existing.options] : ['', ''];
    let correctIndex = existing?.answerIndex ?? 0;
    const choices = h('div', 'quiz-maker-choice-list');
    const formError = h('p', 'quiz-form-error');
    const addChoice = button('+ Add answer choice', 'quiz-small-button', () => {
      if (answerChoices.length >= 6) return;
      answerChoices.push('');
      renderChoices();
    });

    function renderChoices(): void {
      choices.replaceChildren();
      answerChoices.forEach((value, choiceIndex) => {
        const input = h('input', 'quiz-field');
        input.type = 'text';
        input.maxLength = 200;
        input.placeholder = `Answer ${String.fromCharCode(65 + choiceIndex)}`;
        input.value = value;
        input.addEventListener('input', () => { answerChoices[choiceIndex] = input.value; });
        const radio = h('input', 'quiz-answer-radio');
        radio.type = 'radio';
        radio.name = 'quiz-correct-answer';
        radio.checked = correctIndex === choiceIndex;
        radio.setAttribute('aria-label', `Mark answer ${String.fromCharCode(65 + choiceIndex)} correct`);
        radio.addEventListener('change', () => { correctIndex = choiceIndex; });
        const row = h('div', 'quiz-maker-choice-row',
          radio,
          h('span', 'quiz-maker-choice-letter', String.fromCharCode(65 + choiceIndex)),
          input);
        if (answerChoices.length > 2) {
          row.append(button('×', 'quiz-remove-choice', () => {
            answerChoices.splice(choiceIndex, 1);
            if (correctIndex === choiceIndex) correctIndex = 0;
            else if (correctIndex > choiceIndex) correctIndex -= 1;
            renderChoices();
          }));
        }
        choices.append(row);
      });
      addChoice.disabled = answerChoices.length >= 6;
      choices.append(addChoice);
    }
    renderChoices();

    const save = button(existing ? 'Save question' : 'Add question', 'quiz-primary-button', async () => {
      const draft: MyQuestionDraft = {
        text: text.value.trim(),
        options: answerChoices.map((choice) => choice.trim()),
        answerIndex: correctIndex,
        explanation: explanation.value.trim(),
      };
      if (!draft.text || draft.options.some((option) => !option) || draft.options.length < 2 ||
        new Set(draft.options.map((option) => option.toLowerCase())).size !== draft.options.length) {
        formError.textContent = 'Add a question and at least two unique, non-empty answer choices.';
        return;
      }
      save.disabled = true;
      try {
        if (existing) await updateMyQuestion(existing.id, draft);
        else await createMyQuestion(quizId, draft);
        void showMyQuizPage(quizId);
      } catch (err) {
        formError.textContent = messageOf(err);
        save.disabled = false;
      }
    });

    render(
      header(existing ? 'Edit question' : 'Add a question', 'QUIZ MAKER'),
      h('section', 'quiz-maker-page',
        h('button', 'quiz-back-link', '← Back to questions'),
        h('div', 'quiz-maker-card quiz-question-editor',
          h('p', 'quiz-kicker', 'WRITE A QUESTION'),
          h('h2', '', existing ? 'Tidy up your card' : 'Create a question card'),
          h('label', 'quiz-field-label', 'Question'),
          text,
          h('div', 'quiz-maker-section-heading', h('h3', '', 'Answer choices'), h('span', '', 'Select the correct answer')),
          choices,
          h('label', 'quiz-field-label', 'Explanation (shown after each answer)'),
          explanation,
          formError,
          h('div', 'quiz-maker-actions',
            button('Cancel', 'quiz-secondary-button', () => { void showMyQuizPage(quizId); }),
            save))),
    );
    root?.querySelector('.quiz-back-link')?.addEventListener('click', () => { void showMyQuizPage(quizId); });
  }

  function showError(err: unknown, retry: () => void): HTMLElement {
    const panel = h('section', 'quiz-error',
      h('p', 'quiz-error-title', 'The lesson paused'),
      h('p', 'quiz-error-message', messageOf(err)),
      button('Try again', 'quiz-primary-button', retry),
      button('Back to topics', 'quiz-secondary-button', () => { void showTopics(); }));
    return panel;
  }

  async function begin(nextSource: Source): Promise<void> {
    const thisRoundId = ++roundId;
    roundActive = false;
    source = nextSource;
    render(header(nextSource.kind === 'mixed' ? 'Mixed review' : nextSource.kind === 'invited' ? nextSource.title : nextSource.topic.title), h('div', 'quiz-loading', h('span', 'quiz-loader'), h('p', '', 'Shuffling your question cards…')));
    try {
      questions = nextSource.kind === 'mixed'
        ? await getMixedQuestions()
        : nextSource.kind === 'invited' ? [] : await getQuestions(nextSource.topic.id);
      if (thisRoundId !== roundId || !root?.isConnected) return;
      if (questions.length === 0) {
        source = null;
        render(header('No questions yet'),
          h('section', 'quiz-empty',
            h('p', 'quiz-kicker', 'CLASSROOM NOTE'),
            h('h2', '', 'This round has no cards yet'),
            h('p', '', 'Try another topic or ask your teacher to add questions.'),
            button('Back to topics', 'quiz-primary-button', () => { void showTopics(); })));
        return;
      }
      answers = questions.map(() => null);
      graded = new Map();
      skipped.clear();
      index = 0;
      selected = null;
      roundActive = true;
      startClock();
      showQuestion();
    } catch (err) {
      if (thisRoundId !== roundId || !root?.isConnected) return;
      source = null;
      render(header('Quiz'), showError(err, () => { void begin(nextSource); }));
    }
  }

  function showQuestion(): void {
    if (!root) return;
    const question = questions[index];
    selected = answers[index];
    const existingResult = graded.get(question.id);

    const dots = h('div', 'quiz-progress-dots');
    questions.forEach((item, dotIndex) => {
      const dot = h('button', [
        'quiz-progress-dot',
        answers[dotIndex] !== null ? 'is-answered' : '',
        skipped.has(item.id) ? 'is-skipped' : '',
        dotIndex === index ? 'is-current' : '',
        graded.get(item.id)?.correct ? 'is-correct' : '',
        graded.get(item.id) && !graded.get(item.id)?.correct ? 'is-wrong' : '',
      ].filter(Boolean).join(' '));
      dot.type = 'button';
      dot.setAttribute('aria-label', `Go to question ${dotIndex + 1}`);
      dot.addEventListener('click', () => {
        if (dotIndex <= index || graded.has(questions[dotIndex].id)) {
          index = dotIndex;
          showQuestion();
        }
      });
      dots.append(dot);
    });

    clock = h('span', 'quiz-clock', formatTime(Date.now() - startedAt));
    const topLine = h('div', 'quiz-question-topline',
      h('span', 'quiz-question-count', `QUESTION ${index + 1} OF ${questions.length}`),
      dots,
      h('span', 'quiz-time', h('span', '', 'TIME'), clock));

    const optionButtons: HTMLButtonElement[] = [];
    const options = h('div', 'quiz-options');
    question.options.forEach((text, optionIndex) => {
      const option = h('button', 'quiz-option');
      option.type = 'button';
      option.disabled = existingResult !== undefined;
      if (selected === optionIndex) option.classList.add('is-selected');
      if (existingResult) {
        if (optionIndex === existingResult.correctIndex) option.classList.add('is-correct');
        if (optionIndex === selected && !existingResult.correct) option.classList.add('is-wrong');
      }
      const letter = h('span', 'quiz-option-letter', LETTERS[optionIndex]);
      const label = h('span', 'quiz-option-text', text);
      option.append(letter, label);
      option.addEventListener('click', () => {
        if (existingResult) return;
        selected = optionIndex;
        answers[index] = optionIndex;
        skipped.delete(question.id);
        optionButtons.forEach((node, nodeIndex) => node.classList.toggle('is-selected', nodeIndex === optionIndex));
        check.disabled = false;
      });
      optionButtons.push(option);
      options.append(option);
    });

    const check = button(existingResult ? (index === questions.length - 1 ? 'Finish quiz' : 'Next question') : 'Check answer',
      'quiz-primary-button quiz-check-button',
      async () => {
        if (existingResult) {
          if (index === questions.length - 1) showResults();
          else {
            index += 1;
            selected = answers[index];
            showQuestion();
          }
          return;
        }
        if (selected === null) return;
        root?.querySelectorAll<HTMLButtonElement>('.quiz-question-card button').forEach((node) => {
          node.disabled = true;
        });
        await checkAnswer(question);
      });
    check.disabled = selected === null;

    const navItems: Node[] = [
      index > 0
        ? button('← Previous', 'quiz-secondary-button', () => { index -= 1; showQuestion(); })
        : h('span', ''),
    ];
    if (!existingResult) {
      navItems.push(button('Skip question', 'quiz-secondary-button', () => {
        answers[index] = null;
        selected = null;
        skipped.add(question.id);
        if (index === questions.length - 1) showResults();
        else {
          index += 1;
          showQuestion();
        }
      }));
    }
    navItems.push(check);
    const nav = h('div', 'quiz-question-nav', ...navItems);

    const feedback = existingResult
      ? h('aside', `quiz-feedback ${existingResult.correct ? 'is-correct' : 'is-wrong'}`,
        h('div', 'quiz-feedback-icon', existingResult.correct ? '✓' : '×'),
        h('div', '',
          h('p', 'quiz-feedback-label', existingResult.correct ? 'CORRECT!' : 'GOOD TRY'),
          h('strong', '', existingResult.correct ? 'That’s the right answer.' : `Correct answer: ${question.options[existingResult.correctIndex]}`),
          !existingResult.pointsEnabled
            ? h('p', 'quiz-feedback-points', 'Practice only · no points are awarded.')
            : existingResult.pointsAwarded > 0
              ? h('p', 'quiz-feedback-points', `+${existingResult.pointsAwarded} points!`)
              : h('span', ''),
          h('p', 'quiz-feedback-explanation', existingResult.explanation)))
      : h('aside', 'quiz-feedback quiz-feedback-placeholder',
        h('span', 'quiz-feedback-doodle', '✦'),
        h('p', '', 'Choose an answer, then check it to reveal the explanation.'));

    const classroomArt = h('div', 'quiz-classroom-art',
      h('img', 'quiz-desk-left', `${ASSET_BASE}desk-lower-left.svg`),
      h('img', 'quiz-desk-right', `${ASSET_BASE}desk-lower-right.svg`),
      h('img', 'quiz-character', `${ASSET_BASE}player.svg`));

    render(
      header(index === 0 ? 'Today’s quiz' : 'Keep going'),
      h('div', 'quiz-question-layout',
        h('section', 'quiz-question-card',
          topLine,
          h('div', 'quiz-card-body',
            h('div', 'quiz-prompt',
              h('span', 'quiz-prompt-label', 'CHOOSE ONE'),
              h('h2', '', question.text)),
            options,
            feedback,
            nav)),
        h('aside', 'quiz-side-panel',
          h('div', 'quiz-mini-board',
            h('span', 'quiz-mini-board-label', 'STUDY ZONE'),
            h('strong', '', `${graded.size}/${questions.length}`),
            h('p', '', 'answered')),
          stylePicker(true),
          classroomArt)));
  }

  async function checkAnswer(question: QuizQuestion): Promise<void> {
    if (selected === null || !source) return;
    const thisRoundId = roundId;
    const selectedIndex = selected;
    const body: SubmitRequest = {
      ...(source.kind === 'mixed' ? { mixed: true } : source.kind === 'invited' ? { joinCode: source.joinCode } : { topicId: source.topic.id }),
      answers: [{ questionId: question.id, answerIndex: selectedIndex }],
    };
    try {
      const result = await submitQuiz(body);
      if (thisRoundId !== roundId || !roundActive || !root?.isConnected) return;
      const resultForQuestion = result.results[0];
      if (!resultForQuestion) throw new Error('The answer could not be graded.');
      graded.set(question.id, {
        correct: resultForQuestion.correct,
        correctIndex: resultForQuestion.correctIndex,
        explanation: resultForQuestion.explanation,
        pointsAwarded: resultForQuestion.pointsAwarded,
        pointsEnabled: result.pointsEnabled,
      });
      skipped.delete(question.id);
      answers[index] = selectedIndex;
      totalPoints = result.totalPoints;
      if (result.pointsEnabled) {
        options.onPointsChange?.(result.totalPoints);
        window.dispatchEvent(new CustomEvent('points-changed', { detail: { points: result.totalPoints } }));
      }
      if (resultForQuestion.correct) playSuccess();
      else playError();
      showQuestion();
    } catch (err) {
      if (thisRoundId !== roundId || !roundActive || !root?.isConnected) return;
      playError();
      const existing = root?.querySelector('.quiz-question-card');
      if (existing) {
        existing.querySelectorAll<HTMLButtonElement>('button').forEach((node) => {
          node.disabled = false;
        });
        const error = h('p', 'quiz-inline-error', messageOf(err));
        existing.querySelector('.quiz-inline-error')?.remove();
        existing.append(error);
      }
    }
  }

  function showResults(): void {
    roundActive = false;
    finishedMs = Date.now() - startedAt;
    window.clearInterval(ticker);
    const correctCount = [...graded.values()].filter((result) => result.correct).length;
    const pointsEarned = [...graded.values()].reduce((sum, result) => sum + result.pointsAwarded, 0);
    const pointsEnabled = [...graded.values()].every((result) => result.pointsEnabled);
    const streak = bestStreak(questions.map((question) => graded.get(question.id)?.correct === true));

    const review = h('div', 'quiz-review-list');
    questions.forEach((question, questionIndex) => {
      const result = graded.get(question.id);
      if (!result) {
        if (skipped.has(question.id)) {
          review.append(h('article', 'quiz-review-card is-skipped',
            h('div', 'quiz-review-status', '↷'),
            h('div', 'quiz-review-copy',
              h('p', 'quiz-review-question', `${questionIndex + 1}. ${question.text}`),
              h('p', 'quiz-review-answer', 'Skipped · no answer submitted.'))));
        }
        return;
      }
      const mine = answers[questionIndex];
      const card = h('article', `quiz-review-card ${result.correct ? 'is-correct' : 'is-wrong'}`,
        h('div', 'quiz-review-status', result.correct ? '✓' : '×'),
        h('div', 'quiz-review-copy',
          h('p', 'quiz-review-question', `${questionIndex + 1}. ${question.text}`),
          h('p', 'quiz-review-answer', mine !== null ? `Your answer: ${question.options[mine]}` : 'No answer'),
          !result.correct
            ? h('p', 'quiz-review-correct', `Correct answer: ${question.options[result.correctIndex]}`)
            : h('span', ''),
          h('p', 'quiz-review-explanation', result.explanation)));
      review.append(card);
    });

    render(
      header('Round complete'),
      h('div', 'quiz-results-layout',
        h('section', 'quiz-results-summary',
          h('p', 'quiz-kicker', 'ROUND COMPLETE'),
          h('h2', 'quiz-results-score', `${correctCount}/${questions.length}`),
          h('p', 'quiz-results-caption', 'questions correct'),
          h('div', 'quiz-result-stats',
            h('div', '', h('span', '', 'TIME'), h('strong', '', formatTime(finishedMs))),
            h('div', '', h('span', '', 'BEST STREAK'), h('strong', '', `${streak} in a row`)),
            h('div', '', h('span', '', pointsEnabled ? 'POINTS THIS ROUND' : 'PRACTICE ONLY'), h('strong', '', pointsEnabled ? `+${pointsEarned}` : 'No points'))),
          h('div', 'quiz-results-actions',
            button('Try another topic', 'quiz-secondary-button', () => { void showTopics(); }),
      isGuestSession()
        ? button('Sign in to save your points', 'quiz-primary-button', () => { window.dispatchEvent(new Event('request-signin')); })
        : button('Leaderboard', 'quiz-primary-button', () => { void showLeaderboard(); })),
          h('div', 'quiz-results-art',
            h('img', 'quiz-results-player', `${ASSET_BASE}player.svg`),
            h('img', 'quiz-results-desk', `${ASSET_BASE}desk-lower-left.svg`))),
        h('section', 'quiz-results-review',
          h('div', 'quiz-review-heading',
            h('div', '', h('p', 'quiz-kicker', 'ANSWER REVIEW'), h('h2', '', 'What you learned')),
            stylePicker(true)),
          review)));
  }

  async function showLeaderboard(): Promise<void> {
    render(header('Leaderboard'), h('div', 'quiz-loading', h('span', 'quiz-loader'), h('p', '', 'Checking the class rankings…')));
    try {
      const board = await getLeaderboard();
      const rows = h('ol', 'quiz-leaderboard-list');
      board.top.forEach((entry) => {
        const mine = board.me?.userId === entry.userId;
        rows.append(h('li', `quiz-leaderboard-row ${mine ? 'is-me' : ''}`,
          h('span', 'quiz-leaderboard-rank', `#${entry.rank}`),
          h('span', 'quiz-leaderboard-name', mine ? `${entry.username} (you)` : entry.username),
          h('strong', '', `${entry.score} pts`)));
      });
      if (board.top.length === 0) rows.append(h('li', 'quiz-leaderboard-empty', 'No scores yet. Be the first to finish a quiz!'));

      render(
        header('Leaderboard'),
        h('section', 'quiz-leaderboard',
          h('p', 'quiz-kicker', 'CLASS POINTS'),
          h('h2', '', 'Top explorers'),
          h('p', 'quiz-leaderboard-note', `Each unique correct answer earns ${POINTS_PER_CORRECT} points. Ties go by who reached the score first.`),
          rows,
          board.me
            ? h('p', 'quiz-your-rank', `Your rank: #${board.me.rank} · ${board.me.score} points`)
            : h('p', 'quiz-your-rank', 'Finish a quiz correctly to join the board.'),
          h('div', 'quiz-results-actions',
            button('Back to topics', 'quiz-primary-button', () => { void showTopics(); }),
            button('Close quiz', 'quiz-secondary-button', close))));
    } catch (err) {
      render(header('Leaderboard'), showError(err, () => { void showLeaderboard(); }));
    }
  }

  void showTopics();
}

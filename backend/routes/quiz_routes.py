# Owner: Fhil
import json
import random
import secrets
import string
import time
from collections import defaultdict, deque

from flask import Blueprint, jsonify, request, session

from ..auth import admin_required, error, login_required
from ..db import add_points, get_db

bp = Blueprint('quiz', __name__)

POINTS_PER_CORRECT = 10
QUIZ_SIZE = 20  # questions per quiz, for both topic quizzes and the mixed quiz
LEADERBOARD_SIZE = 10  # how many top players the leaderboard lists

# Limits for quizzes students create themselves
MAX_MY_QUIZZES = 20
MAX_QUESTIONS_PER_MY_QUIZ = 50
MAX_TITLE_LEN = 100
DEFAULT_EXPLANATION = 'No explanation added.'

# Invite codes: 6 chars A-Z0-9, unique (enforced by idx_topics_join_code).
JOIN_CODE_ALPHABET = string.ascii_uppercase + string.digits
JOIN_CODE_LEN = 6
# Simple per-user rate limit on join attempts: max JOIN_LIMIT attempts per JOIN_WINDOW seconds.
JOIN_LIMIT = 10
JOIN_WINDOW_SECONDS = 60
_join_attempts: dict[int, deque[float]] = defaultdict(deque)

# Responses follow the frontend contract: {"success": true, "data": ...} with camelCase field names.
# Request bodies use camelCase too (snake_case is still accepted).
_MISSING = object()


def ok(data=None, status: int = 200, **extra):
    body = {'success': True, **extra}
    if data is not None:
        body['data'] = data
    return jsonify(body), status


def pick(body: dict, camel: str):
    """Read a field by its camelCase name, falling back to snake_case. Returns _MISSING when absent."""
    snake = ''.join('_' + c.lower() if c.isupper() else c for c in camel)
    if camel in body:
        return body[camel]
    if snake in body:
        return body[snake]
    return _MISSING


def val(body: dict, camel: str, default=None):
    value = pick(body, camel)
    return default if value is _MISSING else value


def is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def get_visible_topic(db, topic_id: int, user_id: int):
    """The topic row if this student may play it (public, or their own), else None."""
    row = db.execute('SELECT id, title, is_public, owner_id FROM topics WHERE id = ?', (topic_id,)).fetchone()
    if row is not None and (bool(row['is_public']) or row['owner_id'] == user_id):
        return row
    return None


def topic_visible_to(db, topic_id: int, user_id: int) -> bool:
    return get_visible_topic(db, topic_id, user_id) is not None


def student_view(rows) -> list[dict]:
    """Questions as students see them: no answerIndex, no explanation."""
    return [{'id': r['id'], 'topicId': r['topic_id'], 'text': r['text'], 'options': json.loads(r['options'])}
            for r in rows]


def pick_mixed(db, size: int) -> list:
    """Random questions from all public topics, spread as evenly across topics as possible."""
    rows = db.execute(
        'SELECT q.id, q.text, q.options, q.topic_id FROM questions q '
        'JOIN topics t ON t.id = q.topic_id WHERE t.is_public = 1').fetchall()
    pools: dict[int, list] = {}
    for r in rows:
        pools.setdefault(r['topic_id'], []).append(r)
    pool_list = list(pools.values())
    for pool in pool_list:
        random.shuffle(pool)
    random.shuffle(pool_list)  # so no topic is always favoured when 20 doesn't divide evenly
    picked: list = []
    while len(picked) < size and any(pool_list):
        for pool in pool_list:
            if pool and len(picked) < size:
                picked.append(pool.pop())
    random.shuffle(picked)
    return picked


def validate_question(topic_id, text, options, answer_index, explanation) -> str | None:
    """Return an error message, or None when the question is valid."""
    if not is_int(topic_id):
        return 'topicId must be an integer'
    if not isinstance(text, str) or not text.strip():
        return 'text is required'
    if len(text) > 500:
        return 'text is too long (max 500 characters)'
    if not isinstance(options, list) or len(options) < 2 or not all(isinstance(o, str) and o.strip() for o in options):
        return 'options must be a list of at least 2 non-empty strings'
    if len(options) > 6 or any(len(o) > 200 for o in options):
        return 'use at most 6 options, each up to 200 characters'
    if not is_int(answer_index) or not 0 <= answer_index < len(options):
        return 'answerIndex must point at one of the options'
    if not isinstance(explanation, str) or not explanation.strip():
        return 'explanation is required'
    if len(explanation) > 1000:
        return 'explanation is too long (max 1000 characters)'
    return None


def admin_view(row) -> dict:
    """Full question including the answer. Only ever returned to admins or to the question's owner."""
    return {
        'id': row['id'], 'topicId': row['topic_id'], 'text': row['text'],
        'options': json.loads(row['options']), 'answerIndex': row['answer_index'],
        'explanation': row['explanation'],
    }


# ---------- Student endpoints ----------
@bp.get('/api/topics/<int:topic_id>/questions')
def questions(topic_id: int):
    """Up to 20 random questions from the topic. answerIndex and explanation are never included."""
    db = get_db()
    user_id = session.get('user_id')
    if user_id is None:
        topic = db.execute('SELECT id FROM topics WHERE id = ? AND is_public = 1 AND owner_id IS NULL', (topic_id,)).fetchone()
    else:
        topic = get_visible_topic(db, topic_id, user_id)
    if topic is None:
        return error('Topic not found', 404)
    rows = db.execute(
        'SELECT id, topic_id, text, options FROM questions WHERE topic_id = ? ORDER BY RANDOM() LIMIT ?',
        (topic_id, QUIZ_SIZE)).fetchall()
    return ok(student_view(rows))


@bp.get('/api/quiz/mixed/questions')
def mixed_questions():
    """A 20-question quiz drawn from every public topic."""
    return ok(student_view(pick_mixed(get_db(), QUIZ_SIZE)))


@bp.post('/api/quiz/submit')
def submit():
    """Body for a topic quiz: {"topicId": 1, "answers": [{"questionId": 3, "answerIndex": 0}, ...]}
    Body for the mixed quiz: {"mixed": true, "answers": [...]}
    Body for an invited quiz: {"joinCode": "AB12CD", "answers": [...]} — always 0 points for non-owners.
    """
    body = request.get_json(silent=True) or {}
    mixed = body.get('mixed') is True
    join_code = normalize_join_code(body.get('joinCode'))
    topic_id, answers = pick(body, 'topicId'), body.get('answers')
    if not isinstance(answers, list) or not answers or (not mixed and not is_int(topic_id) and join_code is None):
        return error('A non-empty answers list and topicId, mixed=true, or joinCode are required', 400)
    if len(answers) > QUIZ_SIZE:
        return error(f'A quiz has at most {QUIZ_SIZE} questions', 400)

    user_id = session.get('user_id')
    db = get_db()
    earns_points = user_id is not None
    invited = False
    if mixed:
        bank_rows = db.execute(
            'SELECT q.id, q.options, q.answer_index, q.explanation FROM questions q '
            'JOIN topics t ON t.id = q.topic_id WHERE t.is_public = 1').fetchall()
    elif join_code is not None:
        # Invited play: grade against the shared quiz. Non-owners never earn points.
        topic = db.execute(
            'SELECT id, title, owner_id FROM topics WHERE join_code = ?', (join_code,)).fetchone()
        if topic is None:
            return error('Invalid join code', 404)
        invited = True
        # Invited play never awards points to anyone (including the owner) — practice only.
        earns_points = False
        bank_rows = db.execute(
            'SELECT id, options, answer_index, explanation FROM questions WHERE topic_id = ?',
            (topic['id'],)).fetchall()
    else:
        topic = get_visible_topic(db, topic_id, user_id) if user_id is not None else db.execute(
            'SELECT id, title, is_public, owner_id FROM topics WHERE id = ? AND is_public = 1 AND owner_id IS NULL',
            (topic_id,),
        ).fetchone()
        if topic is None:
            return error('Topic not found', 404)
        # Quizzes a student wrote themselves (owner_id set) are practice only. Otherwise a student could
        # write easy questions for themselves and farm points.
        earns_points = earns_points and topic['owner_id'] is None
        bank_rows = db.execute(
            'SELECT id, options, answer_index, explanation FROM questions WHERE topic_id = ?', (topic_id,)).fetchall()
    bank = {r['id']: r for r in bank_rows}

    graded, seen = [], set()
    for a in answers:
        qid = pick(a, 'questionId') if isinstance(a, dict) else _MISSING
        idx = pick(a, 'answerIndex') if isinstance(a, dict) else _MISSING
        if not is_int(qid) or not is_int(idx):
            return error('Each answer needs integer questionId and answerIndex', 400)
        if qid not in bank:
            return error(f'Question {qid} is not part of this quiz', 400)
        if qid in seen:
            return error(f'Question {qid} was answered more than once', 400)
        if not 0 <= idx < len(json.loads(bank[qid]['options'])):
            return error(f'Invalid option for question {qid}', 400)
        seen.add(qid)
        graded.append((qid, idx))

    results, earned = [], 0
    for qid, idx in graded:
        q = bank[qid]
        correct = idx == q['answer_index']
        points = 0
        if correct and earns_points and user_id is not None:
            # A question only pays out once per student, so replaying a quiz can't farm points.
            # The UNIQUE(user_id, question_id) constraint makes this safe even under double submits.
            inserted = db.execute(
                'INSERT OR IGNORE INTO quiz_awards (user_id, question_id) VALUES (?, ?)', (user_id, qid))
            if inserted.rowcount == 1:
                points = POINTS_PER_CORRECT
        earned += points
        results.append({
            'questionId': qid, 'correct': correct, 'pointsAwarded': points,
            'correctIndex': q['answer_index'], 'explanation': q['explanation'],
        })

    total_points = add_points(user_id, earned) if user_id is not None else 0  # commits quiz_awards too
    return ok({
        'results': results,
        'correctCount': sum(r['correct'] for r in results),
        'totalQuestions': len(results),
        'pointsEarned': earned,
        'totalPoints': total_points,
        'pointsEnabled': earns_points,  # False for student-made and invited quizzes: practice only
        'invited': invited,
    })


@bp.get('/api/quiz/leaderboard')
@login_required
def leaderboard():
    """Top students by quiz points, plus the caller's own place.

    Score = POINTS_PER_CORRECT for every different official question a student has answered correctly
    (the quiz_awards rows). Canteen spending does not lower it, and replays cannot raise it.
    Ties: equal scores share a rank (1, 2, 2, 4), listed by who reached the score first.
    Only the display name is shown. Email addresses and admin accounts are left out.
    """
    rows = get_db().execute(
        "SELECT u.id, COALESCE(NULLIF(u.display_name, ''), u.username) AS username, "
        'COUNT(*) AS answered, MAX(a.created_at) AS reached_at '
        'FROM quiz_awards a JOIN users u ON u.id = a.user_id '
        "WHERE u.role = 'student' "
        'GROUP BY u.id ORDER BY answered DESC, reached_at ASC, u.id ASC').fetchall()
    board, rank, previous = [], 0, None
    for position, r in enumerate(rows, start=1):
        if r['answered'] != previous:  # a new, lower score starts a new rank
            rank, previous = position, r['answered']
        board.append({'rank': rank, 'userId': r['id'], 'username': r['username'],
                      'score': r['answered'] * POINTS_PER_CORRECT})
    me = next((e for e in board if e['userId'] == session['user_id']), None)
    return ok({'top': board[:LEADERBOARD_SIZE], 'me': me})


# ---------- Admin endpoints ----------
# The admin quiz page manages the official topics (owner_id IS NULL). Students' private quizzes are not listed.
@bp.get('/api/admin/quiz/topics')
@admin_required
def admin_quiz_topics():
    """Every official topic with how many questions it has, so admins can see which need more."""
    rows = get_db().execute(
        'SELECT t.id, t.title, (SELECT COUNT(*) FROM questions q WHERE q.topic_id = t.id) AS question_count '
        'FROM topics t WHERE t.owner_id IS NULL ORDER BY t.id').fetchall()
    return ok({
        'topics': [{'id': r['id'], 'title': r['title'], 'questionCount': r['question_count']} for r in rows],
        'quizSize': QUIZ_SIZE,
    })


@bp.get('/api/admin/topics/<int:topic_id>/questions')
@admin_required
def admin_topic_questions(topic_id: int):
    """All questions of one official topic, including answerIndex and explanation."""
    db = get_db()
    topic = db.execute('SELECT id, title FROM topics WHERE id = ? AND owner_id IS NULL', (topic_id,)).fetchone()
    if topic is None:
        return error('Topic not found', 404)
    rows = db.execute('SELECT * FROM questions WHERE topic_id = ? ORDER BY id', (topic_id,)).fetchall()
    return ok({
        'topic': {'id': topic['id'], 'title': topic['title'], 'questionCount': len(rows)},
        'questions': [admin_view(r) for r in rows],
        'quizSize': QUIZ_SIZE,
    })


@bp.post('/api/admin/questions')
@admin_required
def create_question():
    b = request.get_json(silent=True) or {}
    topic_id, text, options = val(b, 'topicId'), val(b, 'text'), val(b, 'options')
    answer_index, explanation = val(b, 'answerIndex'), val(b, 'explanation')
    problem = validate_question(topic_id, text, options, answer_index, explanation)
    if problem:
        return error(problem, 400)
    db = get_db()
    if db.execute('SELECT 1 FROM topics WHERE id = ?', (topic_id,)).fetchone() is None:
        return error('Topic not found', 404)
    cur = db.execute(
        'INSERT INTO questions (topic_id, text, options, answer_index, explanation) VALUES (?, ?, ?, ?, ?)',
        (topic_id, text.strip(), json.dumps(options), answer_index, explanation.strip()))
    db.commit()
    row = db.execute('SELECT * FROM questions WHERE id = ?', (cur.lastrowid,)).fetchone()
    return ok(admin_view(row), 201)


@bp.put('/api/admin/questions/<int:question_id>')
@admin_required
def update_question(question_id: int):
    db = get_db()
    row = db.execute('SELECT * FROM questions WHERE id = ?', (question_id,)).fetchone()
    if row is None:
        return error('Question not found', 404)
    b = request.get_json(silent=True) or {}
    current = admin_view(row)
    merged = {k: val(b, k, current[k]) for k in ('topicId', 'text', 'options', 'answerIndex', 'explanation')}
    problem = validate_question(merged['topicId'], merged['text'], merged['options'],
                                merged['answerIndex'], merged['explanation'])
    if problem:
        return error(problem, 400)
    if db.execute('SELECT 1 FROM topics WHERE id = ?', (merged['topicId'],)).fetchone() is None:
        return error('Topic not found', 404)
    db.execute(
        'UPDATE questions SET topic_id = ?, text = ?, options = ?, answer_index = ?, explanation = ? WHERE id = ?',
        (merged['topicId'], merged['text'].strip(), json.dumps(merged['options']),
         merged['answerIndex'], merged['explanation'].strip(), question_id))
    db.commit()
    row = db.execute('SELECT * FROM questions WHERE id = ?', (question_id,)).fetchone()
    return ok(admin_view(row))


@bp.delete('/api/admin/questions/<int:question_id>')
@admin_required
def delete_question(question_id: int):
    db = get_db()
    cur = db.execute('DELETE FROM questions WHERE id = ?', (question_id,))
    db.commit()
    if cur.rowcount == 0:
        return error('Question not found', 404)
    return ok(message='Question deleted')


# ---------- Student-made quizzes ----------
# A student's own quiz is a private topic (owner_id = their id, is_public = 0). It is played with the same
# endpoints as any topic (GET /api/topics/<id>/questions and POST /api/quiz/submit) but never awards points.
def own_topic(db, topic_id: int, user_id: int):
    return db.execute('SELECT id, title FROM topics WHERE id = ? AND owner_id = ?', (topic_id, user_id)).fetchone()


def own_question(db, question_id: int, user_id: int):
    return db.execute(
        'SELECT q.* FROM questions q JOIN topics t ON t.id = q.topic_id WHERE q.id = ? AND t.owner_id = ?',
        (question_id, user_id)).fetchone()


def clean_title(value) -> str | None:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > MAX_TITLE_LEN:
        return None
    return value.strip()


def generate_join_code(db) -> str:
    """A fresh 6-char A-Z0-9 code that is not already in use."""
    for _ in range(50):
        code = ''.join(secrets.choice(JOIN_CODE_ALPHABET) for _ in range(JOIN_CODE_LEN))
        if db.execute('SELECT 1 FROM topics WHERE join_code = ?', (code,)).fetchone() is None:
            return code
    raise RuntimeError('Could not allocate a unique join code')


def join_allowed(user_id: int) -> bool:
    """True when this user may attempt another join (sliding window)."""
    now = time.time()
    window = _join_attempts[user_id]
    while window and now - window[0] > JOIN_WINDOW_SECONDS:
        window.popleft()
    if len(window) >= JOIN_LIMIT:
        return False
    window.append(now)
    return True


def normalize_join_code(raw) -> str | None:
    if not isinstance(raw, str):
        return None
    code = raw.strip().upper()
    if len(code) != JOIN_CODE_LEN or any(c not in JOIN_CODE_ALPHABET for c in code):
        return None
    return code


@bp.get('/api/my/quizzes')
@login_required
def my_quizzes():
    rows = get_db().execute(
        'SELECT t.id, t.title, t.join_code, '
        '(SELECT COUNT(*) FROM questions q WHERE q.topic_id = t.id) AS question_count '
        'FROM topics t WHERE t.owner_id = ? ORDER BY t.id', (session['user_id'],)).fetchall()
    return ok([
        {'id': r['id'], 'title': r['title'], 'questionCount': r['question_count'],
         'joinCode': r['join_code']}
        for r in rows
    ])


@bp.post('/api/my/quizzes')
@login_required
def create_my_quiz():
    """Body: {"title": "My recursion quiz"}"""
    user_id = session['user_id']
    title = clean_title((request.get_json(silent=True) or {}).get('title'))
    if title is None:
        return error(f'title is required (max {MAX_TITLE_LEN} characters)', 400)
    db = get_db()
    owned = db.execute('SELECT COUNT(*) AS n FROM topics WHERE owner_id = ?', (user_id,)).fetchone()['n']
    if owned >= MAX_MY_QUIZZES:
        return error(f'You can have at most {MAX_MY_QUIZZES} quizzes', 409)
    cur = db.execute('INSERT INTO topics (title, owner_id, is_public) VALUES (?, ?, 0)', (title, user_id))
    db.commit()
    return ok({'id': cur.lastrowid, 'title': title, 'questionCount': 0, 'joinCode': None}, 201)


@bp.put('/api/my/quizzes/<int:quiz_id>')
@login_required
def rename_my_quiz(quiz_id: int):
    db = get_db()
    if own_topic(db, quiz_id, session['user_id']) is None:
        return error('Quiz not found', 404)
    title = clean_title((request.get_json(silent=True) or {}).get('title'))
    if title is None:
        return error(f'title is required (max {MAX_TITLE_LEN} characters)', 400)
    db.execute('UPDATE topics SET title = ? WHERE id = ?', (title, quiz_id))
    db.commit()
    return ok({'id': quiz_id, 'title': title})


@bp.delete('/api/my/quizzes/<int:quiz_id>')
@login_required
def delete_my_quiz(quiz_id: int):
    db = get_db()
    if own_topic(db, quiz_id, session['user_id']) is None:
        return error('Quiz not found', 404)
    if db.execute('SELECT 1 FROM lessons WHERE topic_id = ?', (quiz_id,)).fetchone():
        return error('This topic still has lessons. Remove them first.', 409)
    db.execute('DELETE FROM questions WHERE topic_id = ?', (quiz_id,))
    db.execute('DELETE FROM topics WHERE id = ?', (quiz_id,))
    db.commit()
    return ok(message='Quiz deleted')


@bp.get('/api/my/quizzes/<int:quiz_id>/questions')
@login_required
def my_quiz_questions(quiz_id: int):
    """The owner's editing view: includes answerIndex and explanation (these are the student's own questions)."""
    db = get_db()
    topic = own_topic(db, quiz_id, session['user_id'])
    if topic is None:
        return error('Quiz not found', 404)
    rows = db.execute('SELECT * FROM questions WHERE topic_id = ? ORDER BY id', (quiz_id,)).fetchall()
    return ok({'quiz': {'id': topic['id'], 'title': topic['title']}, 'questions': [admin_view(r) for r in rows]})


@bp.post('/api/my/quizzes/<int:quiz_id>/questions')
@login_required
def add_my_question(quiz_id: int):
    """Body: {"text": "...", "options": ["a", "b"], "answerIndex": 0, "explanation": "optional"}"""
    db = get_db()
    if own_topic(db, quiz_id, session['user_id']) is None:
        return error('Quiz not found', 404)
    b = request.get_json(silent=True) or {}
    text, options, answer_index = val(b, 'text'), val(b, 'options'), val(b, 'answerIndex')
    explanation = val(b, 'explanation')
    if explanation is None or (isinstance(explanation, str) and not explanation.strip()):
        explanation = DEFAULT_EXPLANATION
    problem = validate_question(quiz_id, text, options, answer_index, explanation)
    if problem:
        return error(problem, 400)
    count = db.execute('SELECT COUNT(*) AS n FROM questions WHERE topic_id = ?', (quiz_id,)).fetchone()['n']
    if count >= MAX_QUESTIONS_PER_MY_QUIZ:
        return error(f'A quiz can have at most {MAX_QUESTIONS_PER_MY_QUIZ} questions', 409)
    cur = db.execute(
        'INSERT INTO questions (topic_id, text, options, answer_index, explanation) VALUES (?, ?, ?, ?, ?)',
        (quiz_id, text.strip(), json.dumps(options), answer_index, explanation.strip()))
    db.commit()
    row = db.execute('SELECT * FROM questions WHERE id = ?', (cur.lastrowid,)).fetchone()
    return ok(admin_view(row), 201)


@bp.put('/api/my/questions/<int:question_id>')
@login_required
def update_my_question(question_id: int):
    db = get_db()
    row = own_question(db, question_id, session['user_id'])
    if row is None:
        return error('Question not found', 404)
    b = request.get_json(silent=True) or {}
    current = admin_view(row)
    merged = {k: val(b, k, current[k]) for k in ('text', 'options', 'answerIndex', 'explanation')}
    if isinstance(merged['explanation'], str) and not merged['explanation'].strip():
        merged['explanation'] = DEFAULT_EXPLANATION
    # the quiz a question belongs to can't be changed
    problem = validate_question(row['topic_id'], merged['text'], merged['options'],
                                merged['answerIndex'], merged['explanation'])
    if problem:
        return error(problem, 400)
    db.execute(
        'UPDATE questions SET text = ?, options = ?, answer_index = ?, explanation = ? WHERE id = ?',
        (merged['text'].strip(), json.dumps(merged['options']), merged['answerIndex'],
         merged['explanation'].strip(), question_id))
    db.commit()
    row = db.execute('SELECT * FROM questions WHERE id = ?', (question_id,)).fetchone()
    return ok(admin_view(row))


@bp.delete('/api/my/questions/<int:question_id>')
@login_required
def delete_my_question(question_id: int):
    db = get_db()
    if own_question(db, question_id, session['user_id']) is None:
        return error('Question not found', 404)
    db.execute('DELETE FROM questions WHERE id = ?', (question_id,))
    db.commit()
    return ok(message='Question deleted')


# ---------- Invite codes (share / join) ----------
@bp.post('/api/my/quizzes/<int:quiz_id>/share')
@login_required
def share_my_quiz(quiz_id: int):
    """Create (or return) the 6-char join code for this quiz."""
    db = get_db()
    if own_topic(db, quiz_id, session['user_id']) is None:
        return error('Quiz not found', 404)
    row = db.execute('SELECT join_code FROM topics WHERE id = ?', (quiz_id,)).fetchone()
    code = row['join_code'] if row else None
    if not code:
        code = generate_join_code(db)
        db.execute('UPDATE topics SET join_code = ? WHERE id = ?', (code, quiz_id))
        db.commit()
    return ok({'quizId': quiz_id, 'joinCode': code})


@bp.delete('/api/my/quizzes/<int:quiz_id>/share')
@login_required
def unshare_my_quiz(quiz_id: int):
    """Remove the join code so the invite stops working."""
    db = get_db()
    if own_topic(db, quiz_id, session['user_id']) is None:
        return error('Quiz not found', 404)
    db.execute('UPDATE topics SET join_code = NULL WHERE id = ?', (quiz_id,))
    db.commit()
    return ok(message='Share link removed')


@bp.get('/api/quiz/join/<code>')
@login_required
def join_quiz(code: str):
    """Questions for an invited quiz. Never includes answerIndex or explanation. Login required."""
    user_id = session['user_id']
    if not join_allowed(user_id):
        return error('Too many join attempts. Try again in a minute.', 429)
    normalized = normalize_join_code(code)
    if normalized is None:
        return error('Invalid join code', 404)
    db = get_db()
    topic = db.execute(
        'SELECT id, title, owner_id FROM topics WHERE join_code = ?', (normalized,)).fetchone()
    if topic is None:
        return error('Invalid join code', 404)
    rows = db.execute(
        'SELECT id, topic_id, text, options FROM questions WHERE topic_id = ? ORDER BY id',
        (topic['id'],)).fetchall()
    return ok({
        'quiz': {'id': topic['id'], 'title': topic['title'], 'joinCode': normalized},
        'questions': student_view(rows),
        'pointsEnabled': False,
    })

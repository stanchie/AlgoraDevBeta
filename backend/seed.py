import json
from pathlib import Path

from werkzeug.security import generate_password_hash

from .app import admin_password, app
from .db import get_db
from .routes.question_bank import QUESTION_BANK

SEEDS_DIR = Path(__file__).with_name('seeds')
LESSONS_SEED_FILE = SEEDS_DIR / 'lessons_seed.json'

# Explicit bridge between the two content worlds: lessons_seed.json keys topics by slug,
# question_bank.py keys them by title. Every slug here must match a lessons_seed topic and
# every title must exist as a key in QUESTION_BANK (checked below, so a typo fails loudly).
SLUG_TO_TITLE = {
    'arrays': 'Arrays',
    'linked-lists': 'Linked Lists',
    'stack': 'Stack',
    'queue': 'Queue',
    'trees': 'Trees',
    'searching-sorting': 'Searching and Sorting',
}


def load_lesson_seed() -> dict:
    with LESSONS_SEED_FILE.open(encoding='utf-8') as seed_file:
        seed = json.load(seed_file)
    if not isinstance(seed.get('topics'), list) or not isinstance(seed.get('lessons'), list):
        raise ValueError(f'{LESSONS_SEED_FILE} must contain topics and lessons arrays')
    return seed


def check_bridge(seed: dict) -> None:
    """The slug/title bridge, the lesson seed and the question bank must agree."""
    seed_pairs = {topic['slug']: topic['title'] for topic in seed['topics']}
    if seed_pairs != SLUG_TO_TITLE:
        raise ValueError(f'SLUG_TO_TITLE does not match {LESSONS_SEED_FILE}: {seed_pairs!r}')
    missing = [title for title in SLUG_TO_TITLE.values() if title not in QUESTION_BANK]
    if missing:
        raise ValueError(f'QUESTION_BANK has no entry for {missing!r}')


def seed_topics(db, seed: dict) -> dict[str, int]:
    """One row per slug. Reuses an earlier title-only starter row when there is one."""
    topic_ids: dict[str, int] = {}
    for topic_order, topic in enumerate(seed['topics'], start=1):
        slug = topic['slug']
        row = db.execute('SELECT id FROM topics WHERE slug = ?', (slug,)).fetchone()
        if row is None:
            # The starter seed created topics by title only; adopt that row instead of duplicating it.
            row = db.execute('SELECT id FROM topics WHERE title = ? AND slug IS NULL', (topic['title'],)).fetchone()

        values = (
            topic['title'], slug, topic.get('description', ''), topic.get('order', topic_order),
            json.dumps(topic.get('useful_methods', []), ensure_ascii=False),
            topic.get('methods_setup_code', ''),
        )
        if row is None:
            cursor = db.execute(
                '''INSERT INTO topics
                   (title, slug, description, order_no, useful_methods, methods_setup_code, owner_id, is_public)
                   VALUES (?, ?, ?, ?, ?, ?, NULL, 1)''',
                values,
            )
            topic_id = int(cursor.lastrowid)
        else:
            topic_id = int(row['id'])
            db.execute(
                '''UPDATE topics SET title = ?, slug = ?, description = ?, order_no = ?,
                   useful_methods = ?, methods_setup_code = ?, is_public = 1 WHERE id = ?''',
                (*values, topic_id),
            )
        topic_ids[slug] = topic_id
    return topic_ids


def seed_lessons(db, seed: dict, topic_ids: dict[str, int]) -> None:
    for lesson in seed['lessons']:
        slug = lesson['topic_slug']
        if slug not in topic_ids:
            raise ValueError(f'Lesson {lesson.get("title")!r} refers to unknown topic {slug!r}')
        topic_id = topic_ids[slug]
        content = json.dumps(lesson, ensure_ascii=False)
        existing = db.execute(
            'SELECT id FROM lessons WHERE topic_id = ? AND title = ?',
            (topic_id, lesson['title']),
        ).fetchone()
        if existing is None:
            db.execute(
                'INSERT INTO lessons (topic_id, title, content, order_no) VALUES (?, ?, ?, ?)',
                (topic_id, lesson['title'], content, lesson['order_no']),
            )
        else:
            db.execute(
                'UPDATE lessons SET content = ?, order_no = ? WHERE id = ?',
                (content, lesson['order_no'], existing['id']),
            )


def seed_questions(db, topic_ids: dict[str, int]) -> None:
    """30 questions per topic from question_bank.py, placed on the topic with the matching slug."""
    for slug, title in SLUG_TO_TITLE.items():
        topic_id = topic_ids[slug]
        for text, options, answer_index, explanation in QUESTION_BANK[title]:
            # Guarded by (topic_id, text) so a second run adds nothing, and a re-run after an
            # edit updates the existing row instead of duplicating the question.
            existing = db.execute(
                'SELECT id FROM questions WHERE topic_id = ? AND text = ?',
                (topic_id, text),
            ).fetchone()
            if existing is None:
                db.execute(
                    'INSERT INTO questions (topic_id, text, options, answer_index, explanation) '
                    'VALUES (?, ?, ?, ?, ?)',
                    (topic_id, text, json.dumps(options, ensure_ascii=False), answer_index, explanation),
                )
            else:
                db.execute(
                    'UPDATE questions SET options = ?, answer_index = ?, explanation = ? WHERE id = ?',
                    (json.dumps(options, ensure_ascii=False), answer_index, explanation, existing['id']),
                )


def seed_items(db) -> None:
    for name, cost in [('Snack', 20), ('Drink', 15), ('Lunch', 30), ('Cake', 25)]:
        db.execute(
            'INSERT OR IGNORE INTO items (name, cost) SELECT ?, ? WHERE NOT EXISTS '
            '(SELECT 1 FROM items WHERE name = ?)',
            (name, cost, name),
        )


def seed_database() -> None:
    # Fail fast in production: no password, no writes.
    password = admin_password()
    seed = load_lesson_seed()
    check_bridge(seed)
    with app.app_context():
        db = get_db()
        db.execute(
            'INSERT OR IGNORE INTO users (username, password_hash, role) VALUES (?, ?, ?)',
            ('admin', generate_password_hash(password), 'admin'),
        )
        # An earlier version of this seed called the topic 'Searching'. Rename it instead of
        # creating a second one; seed_topics then adopts the renamed row by title.
        db.execute(
            "UPDATE topics SET title = 'Searching and Sorting' WHERE title = 'Searching' AND owner_id IS NULL "
            "AND NOT EXISTS (SELECT 1 FROM topics WHERE title = 'Searching and Sorting')"
        )
        topic_ids = seed_topics(db, seed)
        seed_lessons(db, seed, topic_ids)
        seed_questions(db, topic_ids)
        seed_items(db)
        db.commit()


if __name__ == '__main__':
    seed_database()

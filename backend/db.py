import sqlite3
from pathlib import Path
from flask import current_app, g


def get_db() -> sqlite3.Connection:
    if 'db' not in g:
        g.db = sqlite3.connect(current_app.config['DATABASE'])
        g.db.row_factory = sqlite3.Row
        g.db.execute('PRAGMA foreign_keys = ON')
    return g.db


def close_db(_error: BaseException | None = None) -> None:
    db = g.pop('db', None)
    if db is not None:
        db.close()


def init_db() -> None:
    db = get_db()
    schema = Path(__file__).with_name('schema.sql').read_text(encoding='utf-8')
    db.executescript(schema)
    # Add seed metadata to databases created before the JSON lesson seed existed.
    topic_columns = {row['name'] for row in db.execute('PRAGMA table_info(topics)')}
    migrations = {
        'slug': 'TEXT',
        'description': "TEXT NOT NULL DEFAULT ''",
        'order_no': 'INTEGER NOT NULL DEFAULT 0',
        'useful_methods': "TEXT NOT NULL DEFAULT '[]'",
        'methods_setup_code': "TEXT NOT NULL DEFAULT ''",
    }
    for name, definition in migrations.items():
        if name not in topic_columns:
            db.execute(f'ALTER TABLE topics ADD COLUMN {name} {definition}')
    user_columns = {row['name'] for row in db.execute('PRAGMA table_info(users)')}
    if 'avatar' not in user_columns:
        db.execute("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT 'sky'")
    if 'email' not in user_columns:
        db.execute('ALTER TABLE users ADD COLUMN email TEXT')
    if 'display_name' not in user_columns:
        db.execute("ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''")
    if 'join_code' not in topic_columns:
        db.execute('ALTER TABLE topics ADD COLUMN join_code TEXT NULL')
        topic_columns = {row['name'] for row in db.execute('PRAGMA table_info(topics)')}
    db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE) WHERE email IS NOT NULL')
    db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_topics_slug ON topics(slug) WHERE slug IS NOT NULL')
    db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_topics_join_code ON topics(join_code) WHERE join_code IS NOT NULL')
    db.commit()


def add_points(user_id: int, amount: int) -> int:
    db = get_db()
    db.execute('UPDATE users SET points = points + ? WHERE id = ?', (amount, user_id))
    db.commit()
    row = db.execute('SELECT points FROM users WHERE id = ?', (user_id,)).fetchone()
    return int(row['points']) if row else 0

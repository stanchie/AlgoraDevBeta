import re
import secrets
import sqlite3
import time

from flask import Blueprint, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash
from ..auth import error, login_required
from ..db import get_db

bp = Blueprint('auth', __name__)

# 2 to 20 characters: letters, digits and underscore only.
USERNAME_RE = re.compile(r'^[A-Za-z0-9_]{2,20}$')
MIN_PASSWORD_LEN = 6
EMAIL_RE = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
DISPLAY_NAME_RE = re.compile(r'^[A-Za-z0-9_ ]{2,20}$')

# Deliberately simple per-username attempt counter: no locks, no sleep, just a counter held
# in memory. It only slows down guessing against one name; it is not a substitute for real
# rate limiting in production.
MAX_ATTEMPTS = 5
ATTEMPT_WINDOW_SECONDS = 300
_failed_attempts: dict[str, list[float]] = {}


def _too_many_attempts(username: str) -> bool:
    now = time.monotonic()
    recent = [t for t in _failed_attempts.get(username, []) if now - t < ATTEMPT_WINDOW_SECONDS]
    _failed_attempts[username] = recent
    return len(recent) >= MAX_ATTEMPTS


def _record_failure(username: str) -> None:
    _failed_attempts.setdefault(username, []).append(time.monotonic())


def _clear_failures(username: str) -> None:
    _failed_attempts.pop(username, None)


def public_user(row):
    display_name = row['display_name'] or row['username']
    return {
        'id': row['id'], 'username': display_name, 'displayName': display_name,
        'role': row['role'], 'points': row['points'],
        'avatarColor': row['avatar_color'], 'avatarId': row['avatar'],
    }


def establish_session(user):
    session.clear()
    session['user_id'] = user['id']
    return jsonify(success=True, data=public_user(user))


@bp.post('/api/register')
def register():
    data = request.get_json(silent=True) or {}
    email = data.get('email')
    password = data.get('password')
    display_name = data.get('displayName')
    avatar = data.get('avatarId', 'sky')
    if not isinstance(email, str) or len(email.strip()) > 254 or not EMAIL_RE.fullmatch(email.strip()):
        return error('Enter a valid email address', 400)
    email = email.strip().casefold()
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LEN:
        return error(f'Password must be at least {MIN_PASSWORD_LEN} characters', 400)
    if not isinstance(display_name, str) or not DISPLAY_NAME_RE.fullmatch(display_name.strip()):
        return error('Name must be 2 to 20 letters, numbers, underscores or spaces', 400)
    if not isinstance(avatar, str) or avatar not in AVATAR_IDS:
        return error('Avatar is not available', 400)

    db = get_db()
    internal_username = f'player_{secrets.token_hex(12)}'
    try:
        cursor = db.execute(
            'INSERT INTO users (username, password_hash, email, display_name, avatar) VALUES (?, ?, ?, ?, ?)',
            (internal_username, generate_password_hash(password), email, display_name.strip(), avatar),
        )
        db.commit()
    except sqlite3.IntegrityError:
        return error('An account already uses that email address', 409)
    user = db.execute('SELECT * FROM users WHERE id = ?', (cursor.lastrowid,)).fetchone()
    if user is None:
        return error('Could not create the account', 500)
    session.clear()
    session['user_id'] = user['id']
    return jsonify(success=True, data=public_user(user))


@bp.post('/api/login')
def login():
    """Sign in with email, or retain username sign-in for existing and admin accounts."""
    data = request.get_json(silent=True) or {}
    username = data.get('username')
    email = data.get('email')
    password = data.get('password')

    identifier = email if isinstance(email, str) else username
    if not isinstance(identifier, str) or not isinstance(password, str):
        return error('Email and password are required', 400)
    identifier = identifier.strip()
    is_email = '@' in identifier
    if is_email and (len(identifier) > 254 or not EMAIL_RE.fullmatch(identifier)):
        return error('Enter a valid email address', 400)
    if not is_email and not USERNAME_RE.fullmatch(identifier):
        return error('Enter a valid email address or username', 400)

    attempt_key = identifier.casefold()
    if _too_many_attempts(attempt_key):
        return error('Too many attempts. Wait a few minutes and try again.', 429)

    db = get_db()
    query = 'SELECT * FROM users WHERE email = ? COLLATE NOCASE' if is_email else 'SELECT * FROM users WHERE username = ?'
    user = db.execute(query, (attempt_key if is_email else identifier,)).fetchone()

    if user is None:
        if is_email:
            _record_failure(attempt_key)
            return error('No account found for that email. Create an account first.', 401)
        if len(password) < MIN_PASSWORD_LEN:
            return error(f'Password must be at least {MIN_PASSWORD_LEN} characters', 400)
        try:
            cursor = db.execute('INSERT INTO users (username, password_hash) VALUES (?, ?)',
                                (identifier, generate_password_hash(password)))
            db.commit()
        except sqlite3.IntegrityError:
            # Lost a race with another first-time login for the same name: fall back to checking it.
            user = db.execute('SELECT * FROM users WHERE username = ?', (identifier,)).fetchone()
        else:
            user = db.execute('SELECT * FROM users WHERE id = ?', (cursor.lastrowid,)).fetchone()

    if user is None:
        return error('Could not sign in. Try again.', 500)
    if not check_password_hash(user['password_hash'], password):
        _record_failure(attempt_key)
        return error('Email or password is incorrect.', 401)

    _clear_failures(attempt_key)
    session.clear()
    session['user_id'] = user['id']
    return jsonify(success=True, data=public_user(user))


@bp.post('/api/logout')
def logout():
    session.clear()
    return jsonify(success=True, message='Logged out')


@bp.get('/api/me')
@login_required
def me():
    row = get_db().execute('SELECT * FROM users WHERE id = ?', (session['user_id'],)).fetchone()
    if row is None:
        session.clear()
        return error('Authentication required', 401)
    return jsonify(success=True, data=public_user(row))


AVATAR_IDS = frozenset({'sky', 'coral', 'mint', 'violet', 'gold', 'rose'})


@bp.patch('/api/me/profile')
@login_required
def update_profile():
    body = request.get_json(silent=True) or {}
    display_name = body.get('displayName')
    avatar = body.get('avatarId')
    if not isinstance(display_name, str) or not DISPLAY_NAME_RE.fullmatch(display_name.strip()):
        return error('Name must be 2 to 20 letters, numbers, underscores or spaces', 400)
    if not isinstance(avatar, str) or avatar not in AVATAR_IDS:
        return error('Avatar is not available', 400)
    db = get_db()
    db.execute('UPDATE users SET display_name = ?, avatar = ? WHERE id = ?',
               (display_name.strip(), avatar, session['user_id']))
    db.commit()
    row = db.execute('SELECT * FROM users WHERE id = ?', (session['user_id'],)).fetchone()
    if row is None:
        session.clear()
        return error('Authentication required', 401)
    return jsonify(success=True, data=public_user(row))


@bp.patch('/api/me/avatar')
@login_required
def update_avatar():
    body = request.get_json(silent=True) or {}
    avatar_id = body.get('avatarId')
    if not isinstance(avatar_id, str) or avatar_id not in AVATAR_IDS:
        return error('avatarId is not available', 400)
    db = get_db()
    user_id = session['user_id']
    db.execute('UPDATE users SET avatar = ? WHERE id = ?', (avatar_id, user_id))
    db.commit()
    row = db.execute('SELECT * FROM users WHERE id = ?', (user_id,)).fetchone()
    if row is None:
        session.clear()
        return error('Authentication required', 401)
    return jsonify(success=True, data=public_user(row))

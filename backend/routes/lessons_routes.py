# Owner: Hazel
from flask import Blueprint, jsonify, session
from ..auth import admin_required, login_required
from ..db import get_db

bp = Blueprint('lessons', __name__)


def todo():
    return jsonify(success=False, message='TODO'), 501

@bp.get('/api/topics')
def topics():
    """Topics this caller may see: the official ones, plus any private quiz they own.

    Requires a login (agreed in Phase 4). A student only ever sees their own private
    quizzes, never someone else's.
    """
    db = get_db()
    user_id = session.get('user_id')
    if user_id is None:
        rows = db.execute(
            '''SELECT t.id, t.slug, t.title, t.description, t.owner_id, t.is_public,
                      (SELECT COUNT(*) FROM lessons l WHERE l.topic_id = t.id) AS lesson_count
               FROM topics t WHERE t.owner_id IS NULL AND t.is_public = 1
               ORDER BY t.order_no, t.id'''
        ).fetchall()
    else:
        rows = db.execute(
        '''SELECT t.id, t.slug, t.title, t.description, t.owner_id, t.is_public,
                  (SELECT COUNT(*) FROM lessons l WHERE l.topic_id = t.id) AS lesson_count
           FROM topics t WHERE t.owner_id IS NULL OR t.owner_id = ?
           ORDER BY t.order_no, t.id''',
            (user_id,),
        ).fetchall()
    return jsonify(success=True, data=[
        {
            'id': r['id'],
            'slug': r['slug'],
            'title': r['title'],
            'description': r['description'],
            'ownerId': r['owner_id'],
            'isPublic': bool(r['is_public']),
            'lessonCount': r['lesson_count'],
        }
        for r in rows
    ])

@bp.get('/api/topics/<int:topic_id>/lessons')
def lessons(topic_id: int): return todo()
@bp.post('/api/admin/topics')
@admin_required
def create_topic(): return todo()
@bp.put('/api/admin/topics/<int:topic_id>')
@admin_required
def update_topic(topic_id: int): return todo()
@bp.delete('/api/admin/topics/<int:topic_id>')
@admin_required
def delete_topic(topic_id: int): return todo()
@bp.post('/api/admin/lessons')
@admin_required
def create_lesson(): return todo()
@bp.put('/api/admin/lessons/<int:lesson_id>')
@admin_required
def update_lesson(lesson_id: int): return todo()
@bp.delete('/api/admin/lessons/<int:lesson_id>')
@admin_required
def delete_lesson(lesson_id: int): return todo()

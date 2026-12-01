# Owner: Hazel
from flask import Blueprint, jsonify, request, session
from ..auth import admin_required, error
from ..db import get_db

bp = Blueprint('canteen', __name__)

def todo(): return jsonify(success=False, message='TODO'), 501

@bp.get('/api/canteen/items')
def items():
    """The shop as it is stored: id, name and the server's price."""
    rows = get_db().execute('SELECT id, name, cost FROM items ORDER BY cost, id').fetchall()
    return jsonify(success=True, data=[
        {'id': r['id'], 'name': r['name'], 'cost': r['cost']} for r in rows
    ])

@bp.post('/api/canteen/buy')
def buy():
    """Spend points on an item.

    The price always comes from the items table, never from the request body, and the
    deduction plus the purchase row are written in one transaction so a failure cannot
    charge the student without recording what they bought.
    """
    body = request.get_json(silent=True) or {}
    item_id = body.get('itemId')
    if isinstance(item_id, bool) or not isinstance(item_id, int):
        return error('itemId must be an integer', 400)

    db = get_db()
    item = db.execute('SELECT id, name, cost FROM items WHERE id = ?', (item_id,)).fetchone()
    if item is None:
        return error('That item is not on the menu', 404)

    user_id = session.get('user_id')
    if user_id is None:
        balance = int(session.get('guest_points', 100))
        if balance < item['cost']:
            return error(f'You need {item["cost"] - balance} more points for {item["name"]}', 400)
        total = balance - item['cost']
        session['guest_points'] = total
    else:
        balance = db.execute('SELECT points FROM users WHERE id = ?', (user_id,)).fetchone()
        if balance is None:
            return error('Authentication required', 401)
        if balance['points'] < item['cost']:
            return error(f'You need {item["cost"] - balance["points"]} more points for {item["name"]}', 400)

        # One transaction: deduct and record together for account purchases.
        db.execute('UPDATE users SET points = points - ? WHERE id = ?', (item['cost'], user_id))
        db.execute(
            'INSERT INTO purchases (user_id, item_id, cost) VALUES (?, ?, ?)',
            (user_id, item['id'], item['cost']),
        )
        db.commit()
        total = db.execute('SELECT points FROM users WHERE id = ?', (user_id,)).fetchone()['points']
    return jsonify(success=True, data={
        'success': True,
        'message': f'Enjoy your {item["name"].lower()}! −{item["cost"]} points.',
        'totalPoints': total,
    })

@bp.post('/api/admin/items')
@admin_required
def create_item(): return todo()
@bp.put('/api/admin/items/<int:item_id>')
@admin_required
def update_item(item_id: int): return todo()
@bp.delete('/api/admin/items/<int:item_id>')
@admin_required
def delete_item(item_id: int): return todo()
@bp.get('/api/points')
def points():
    user_id = session.get('user_id')
    if user_id is None:
        return jsonify(success=True, data={'points': int(session.get('guest_points', 100))})
    row = get_db().execute('SELECT points FROM users WHERE id = ?', (user_id,)).fetchone()
    if row is None:
        return jsonify(success=False, message='Authentication required'), 401
    return jsonify(success=True, data={'points': row['points']})

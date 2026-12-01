import os
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory
from .db import close_db, init_db
from .routes.auth_routes import bp as auth_bp
from .routes.lessons_routes import bp as lessons_bp
from .routes.quiz_routes import bp as quiz_bp
from .routes.canteen_routes import bp as canteen_bp


def env_flag(name: str) -> bool:
    """Truthy env flag. Unset or empty means off, so FLASK_DEBUG is off by default."""
    return os.environ.get(name, '').strip().lower() in {'1', 'true', 'yes', 'on'}


def admin_password() -> str:
    """ADMIN_PASSWORD from the environment; the dev fallback exists only under FLASK_DEBUG."""
    password = os.environ.get('ADMIN_PASSWORD')
    if password:
        return password
    if env_flag('FLASK_DEBUG'):
        return 'admin-dev-password'
    raise RuntimeError(
        'ADMIN_PASSWORD is required when FLASK_DEBUG is off. '
        'Set the ADMIN_PASSWORD environment variable before seeding.'
    )


def create_app(test_config: dict | None = None) -> Flask:
    debug = env_flag('FLASK_DEBUG')
    secret_key = os.environ.get('SECRET_KEY')
    if not secret_key:
        if test_config and test_config.get('SECRET_KEY'):
            secret_key = str(test_config['SECRET_KEY'])
        elif debug:
            # Dev convenience only: unreachable when FLASK_DEBUG is off.
            secret_key = 'dev-only-change-me'
        else:
            raise RuntimeError(
                'SECRET_KEY is required when FLASK_DEBUG is off. '
                'Set the SECRET_KEY environment variable before starting the app.'
            )

    app = Flask(__name__, static_folder=None)
    app.config.from_mapping(
        SECRET_KEY=secret_key,
        DEBUG=debug,
        # DATABASE_PATH is the production name; DATABASE is kept as a legacy fallback.
        DATABASE=os.environ.get('DATABASE_PATH')
            or os.environ.get('DATABASE')
            or str(Path(__file__).with_name('game.db')),
        DIST_DIR=str(Path(__file__).resolve().parent.parent / 'static' / 'dist'),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE='Lax',
        SESSION_COOKIE_SECURE=not debug,
    )
    if test_config:
        app.config.update(test_config)
    app.register_blueprint(auth_bp)
    app.register_blueprint(lessons_bp)
    app.register_blueprint(quiz_bp)
    app.register_blueprint(canteen_bp)
    app.teardown_appcontext(close_db)

    @app.errorhandler(404)
    def not_found(_error):
        # API misses stay JSON; every other GET falls back to the SPA shell.
        if request.path.startswith('/api/'):
            return jsonify(success=False, message='Not found'), 404
        if request.method == 'GET' and not request.path.startswith(('/static/', '/assets/')):
            return send_from_directory(app.config['DIST_DIR'], 'index.html')
        return jsonify(success=False, message='Not found'), 404

    @app.get('/')
    def index():
        return send_from_directory(app.config['DIST_DIR'], 'index.html')

    @app.get('/admin')
    def admin_page():
        return send_from_directory(app.config['DIST_DIR'], 'admin.html')

    @app.get('/static/dist/<path:filename>')
    def built_assets(filename: str):
        return send_from_directory(app.config['DIST_DIR'], filename)

    @app.get('/assets/<path:filename>')
    def game_assets(filename: str):
        return send_from_directory(str(Path(app.config['DIST_DIR']) / 'assets'), filename)

    with app.app_context():
        init_db()
    return app


app = create_app()

if __name__ == '__main__':
    app.run(host='127.0.0.1', port=int(os.environ.get('PORT', '5000')))

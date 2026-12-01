"""WSGI entry point for production servers (PythonAnywhere, gunicorn, ...).

Import as ``backend.wsgi`` with the project root on sys.path; the WSGI
application is exposed as ``application``.
"""
from .app import app

application = app

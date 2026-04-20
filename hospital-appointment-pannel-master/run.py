"""
Start the hospital appointment server from the workspace root.

From this folder run:

    python run.py

This runs the real app in hospital-appointment-pannel-main/ so imports and Flask's
debug reloader work correctly.
"""
import os
import subprocess
import sys


def _find_python(root_dir):
    candidates = [
        os.path.join(root_dir, ".venv", "Scripts", "python.exe"),
        os.path.join(os.path.dirname(root_dir), ".venv", "Scripts", "python.exe"),
    ]
    for candidate in candidates:
        if os.path.isfile(candidate):
            return candidate
    return sys.executable


if __name__ == "__main__":
    _root = os.path.dirname(os.path.abspath(__file__))
    _inner_dir = os.path.join(_root, "hospital-appointment-pannel-main")
    _inner_app = os.path.join(_inner_dir, "app.py")
    if not os.path.isfile(_inner_app):
        raise SystemExit(
            "Could not find app.py at:\n  " + _inner_app + "\n"
            "Open the correct project folder and try again."
        )

    _env = os.environ.copy()
    _env.setdefault("FLASK_DEBUG", "0")
    _python = _find_python(_root)
    raise SystemExit(subprocess.call([_python, _inner_app], cwd=_inner_dir, env=_env))

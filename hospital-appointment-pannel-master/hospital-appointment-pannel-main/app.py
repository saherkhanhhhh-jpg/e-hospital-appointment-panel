"""
Smart Appointment & Short Queue Management — Flask API + Socket.IO
"""
import datetime
import os
import re
import sqlite3

import jwt
from flask import Flask, abort, jsonify, request, send_from_directory
from flask_cors import CORS
from flask_socketio import SocketIO
from functools import wraps
from werkzeug.security import check_password_hash, generate_password_hash

from queue_engine import estimate_wait_minutes, position_in_smart_queue, sort_waiting_appointments

# ── Config ───────────────────────────────────────────────────────────────────
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "clinic.db")
SECRET_KEY = os.environ.get("SECRET_KEY", "super-secret-key-change-in-production")

app = Flask(__name__, static_folder="static", static_url_path="")
CORS(app)
app.config["SECRET_KEY"] = SECRET_KEY
socketio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")

PRIORITY_MAP = {"normal": 0, "vip": 10, "emergency": 100}


def ensure_db():
    if not os.path.exists(DB_PATH):
        from init_db import init_db

        init_db()
    else:
        from init_db import migrate_db

        conn = sqlite3.connect(DB_PATH)
        migrate_db(conn)
        conn.close()


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def row_to_dict(row):
    return dict(row) if row else None


def broadcast_queue_update():
    socketio.emit(
        "queue_update",
        {"ts": datetime.datetime.utcnow().isoformat() + "Z"},
        namespace="/",
    )


# ── Auth ───────────────────────────────────────────────────────────────────────
def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        if "Authorization" in request.headers:
            parts = request.headers["Authorization"].split()
            if len(parts) == 2 and parts[0] == "Bearer":
                token = parts[1]
        if not token:
            return jsonify({"error": "Token is missing"}), 401
        try:
            data = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
            current_user_id = data["user_id"]
        except jwt.ExpiredSignatureError:
            return jsonify({"error": "Token has expired"}), 401
        except jwt.InvalidTokenError:
            return jsonify({"error": "Token is invalid"}), 401
        return f(current_user_id, *args, **kwargs)

    return decorated


# ══════════════════════════════════════════════════════════════════════════════
#  STATIC
# ══════════════════════════════════════════════════════════════════════════════
@app.route("/")
def serve_index():
    return send_from_directory(app.static_folder, "index.html")


# ══════════════════════════════════════════════════════════════════════════════
#  SOCKET.IO
# ══════════════════════════════════════════════════════════════════════════════
@socketio.on("connect")
def handle_connect():
    return True


# ══════════════════════════════════════════════════════════════════════════════
#  AUTH
# ══════════════════════════════════════════════════════════════════════════════
@app.route("/api/admin/login", methods=["POST"])
def admin_login():
    data = request.get_json() or {}
    username = data.get("username", "")
    password = data.get("password", "")
    db = get_db()
    user = db.execute("SELECT * FROM admin_users WHERE username = ?", (username,)).fetchone()
    db.close()
    if user and check_password_hash(user["password_hash"], password):
        token = jwt.encode(
            {
                "user_id": user["id"],
                "exp": datetime.datetime.utcnow() + datetime.timedelta(hours=24),
            },
            SECRET_KEY,
            algorithm="HS256",
        )
        if isinstance(token, bytes):
            token = token.decode("utf-8")
        return jsonify({"token": token, "username": user["username"]})
    return jsonify({"error": "Invalid credentials"}), 401


# ══════════════════════════════════════════════════════════════════════════════
#  DEPARTMENTS
# ══════════════════════════════════════════════════════════════════════════════
@app.route("/api/departments", methods=["GET"])
def get_departments():
    db = get_db()
    rows = db.execute("SELECT * FROM departments WHERE is_active = 1 ORDER BY name").fetchall()
    db.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/departments", methods=["POST"])
@token_required
def create_department(uid):
    data = request.get_json() or {}
    db = get_db()
    try:
        db.execute(
            "INSERT INTO departments (name, description, floor) VALUES (?, ?, ?)",
            (data["name"], data.get("description", ""), data.get("floor", "")),
        )
        db.commit()
    except sqlite3.IntegrityError:
        db.close()
        return jsonify({"error": "Department already exists"}), 400
    db.close()
    return jsonify({"message": "Department created"}), 201


@app.route("/api/departments/<int:dept_id>", methods=["PUT"])
@token_required
def update_department(uid, dept_id):
    data = request.get_json() or {}
    db = get_db()
    db.execute(
        "UPDATE departments SET name=?, description=?, floor=?, is_active=? WHERE id=?",
        (data["name"], data.get("description", ""), data.get("floor", ""), data.get("is_active", 1), dept_id),
    )
    db.commit()
    db.close()
    return jsonify({"message": "Department updated"})


@app.route("/api/departments/<int:dept_id>", methods=["DELETE"])
@token_required
def delete_department(uid, dept_id):
    db = get_db()
    db.execute("UPDATE departments SET is_active = 0 WHERE id = ?", (dept_id,))
    db.commit()
    db.close()
    return jsonify({"message": "Department deleted"})


# ══════════════════════════════════════════════════════════════════════════════
#  DOCTORS
# ══════════════════════════════════════════════════════════════════════════════
@app.route("/api/doctors", methods=["GET"])
def get_doctors():
    dept_id = request.args.get("department_id")
    db = get_db()
    if dept_id:
        rows = db.execute(
            "SELECT d.*, dep.name as department_name FROM doctors d JOIN departments dep ON d.department_id = dep.id WHERE d.is_active = 1 AND d.department_id = ? ORDER BY d.name",
            (dept_id,),
        ).fetchall()
    else:
        rows = db.execute(
            "SELECT d.*, dep.name as department_name FROM doctors d JOIN departments dep ON d.department_id = dep.id WHERE d.is_active = 1 ORDER BY d.name"
        ).fetchall()
    db.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/doctors/<int:doc_id>/slots", methods=["GET"])
def get_doctor_slots(doc_id):
    """Return available time slots for a doctor on a given date."""
    appt_date = request.args.get("date", datetime.date.today().isoformat())
    db = get_db()
    doc = db.execute("SELECT * FROM doctors WHERE id = ? AND is_active = 1", (doc_id,)).fetchone()
    if not doc:
        db.close()
        return jsonify({"error": "Doctor not found"}), 404
    doc = dict(doc)

    def parse_hhmm(s):
        m = re.match(r"^(\d{1,2}):(\d{2})$", (s or "09:00").strip())
        if not m:
            return 9 * 60
        return int(m.group(1)) * 60 + int(m.group(2))

    def format_slot(mins):
        h24, m = divmod(int(mins), 60)
        h12 = h24 % 12 or 12
        ampm = "AM" if h24 < 12 else "PM"
        return f"{h12}:{m:02d} {ampm}"

    start_m = parse_hhmm(doc.get("work_start") or "09:00")
    end_m = parse_hhmm(doc.get("work_end") or "17:00")
    slot_min = max(5, int(doc.get("slot_minutes") or 15))

    slots = []
    cur = start_m
    while cur + slot_min <= end_m:
        label = format_slot(cur)
        taken = db.execute(
            """
            SELECT COUNT(*) as c FROM appointments
            WHERE doctor_id = ? AND appointment_date = ? AND appointment_time = ?
              AND status != 'cancelled'
            """,
            (doc_id, appt_date, label),
        ).fetchone()["c"]
        slots.append({"time": label, "available": taken == 0})
        cur += slot_min

    db.close()
    return jsonify({"date": appt_date, "doctor_id": doc_id, "slots": slots})


@app.route("/api/doctors", methods=["POST"])
@token_required
def create_doctor(uid):
    data = request.get_json() or {}
    db = get_db()
    db.execute(
        """INSERT INTO doctors (name, specialization, department_id, availability, phone, email,
           slot_minutes, work_start, work_end, avg_consult_minutes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            data["name"],
            data.get("specialization", ""),
            data["department_id"],
            data.get("availability", "Available"),
            data.get("phone", ""),
            data.get("email", ""),
            int(data.get("slot_minutes", 15)),
            data.get("work_start", "09:00"),
            data.get("work_end", "17:00"),
            int(data.get("avg_consult_minutes", 15)),
        ),
    )
    db.commit()
    db.close()
    broadcast_queue_update()
    return jsonify({"message": "Doctor created"}), 201


@app.route("/api/doctors/<int:doc_id>", methods=["PUT"])
@token_required
def update_doctor(uid, doc_id):
    data = request.get_json() or {}
    db = get_db()
    db.execute(
        """UPDATE doctors SET name=?, specialization=?, department_id=?, availability=?, phone=?, email=?,
           slot_minutes=?, work_start=?, work_end=?, avg_consult_minutes=?, is_active=? WHERE id=?""",
        (
            data["name"],
            data.get("specialization", ""),
            data["department_id"],
            data.get("availability", "Available"),
            data.get("phone", ""),
            data.get("email", ""),
            int(data.get("slot_minutes", 15)),
            data.get("work_start", "09:00"),
            data.get("work_end", "17:00"),
            int(data.get("avg_consult_minutes", 15)),
            data.get("is_active", 1),
            doc_id,
        ),
    )
    db.commit()
    db.close()
    broadcast_queue_update()
    return jsonify({"message": "Doctor updated"})


@app.route("/api/doctors/<int:doc_id>", methods=["DELETE"])
@token_required
def delete_doctor(uid, doc_id):
    db = get_db()
    db.execute("UPDATE doctors SET is_active = 0 WHERE id = ?", (doc_id,))
    db.commit()
    db.close()
    broadcast_queue_update()
    return jsonify({"message": "Doctor deleted"})


# ══════════════════════════════════════════════════════════════════════════════
#  APPOINTMENTS / QUEUE
# ══════════════════════════════════════════════════════════════════════════════
@app.route("/api/appointments", methods=["POST"])
def create_appointment():
    data = request.get_json() or {}
    plabel = (data.get("priority_label") or "normal").lower()
    if plabel not in PRIORITY_MAP:
        plabel = "normal"
    priority = PRIORITY_MAP[plabel]

    db = get_db()
    taken = db.execute(
        """
        SELECT COUNT(*) as c FROM appointments
        WHERE doctor_id = ? AND appointment_date = ? AND appointment_time = ?
          AND status != 'cancelled'
        """,
        (data["doctor_id"], data["appointment_date"], data["appointment_time"]),
    ).fetchone()["c"]
    if taken > 0:
        db.close()
        return jsonify({"error": "This time slot is already booked. Please choose another time."}), 409

    row = db.execute(
        "SELECT COALESCE(MAX(queue_number), 0) + 1 as next_num FROM appointments WHERE doctor_id = ? AND appointment_date = ?",
        (data["doctor_id"], data["appointment_date"]),
    ).fetchone()
    queue_number = row["next_num"]

    db.execute(
        """INSERT INTO appointments (patient_name, patient_phone, patient_email, department_id, doctor_id,
           appointment_date, appointment_time, queue_number, priority, priority_label, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            data["patient_name"],
            data["patient_phone"],
            data.get("patient_email", ""),
            data["department_id"],
            data["doctor_id"],
            data["appointment_date"],
            data["appointment_time"],
            queue_number,
            priority,
            plabel,
            data.get("notes", ""),
        ),
    )
    db.commit()

    appt_id = db.execute("SELECT last_insert_rowid() as id").fetchone()["id"]
    db.close()
    broadcast_queue_update()
    return jsonify({"message": "Appointment booked", "queue_number": queue_number, "id": appt_id, "priority_label": plabel}), 201


@app.route("/api/appointments", methods=["GET"])
def get_appointments():
    date = request.args.get("date", datetime.date.today().isoformat())
    doctor_id = request.args.get("doctor_id")
    department_id = request.args.get("department_id")
    status = request.args.get("status")

    db = get_db()
    query = """
        SELECT a.*, d.name as doctor_name, dep.name as department_name
        FROM appointments a
        JOIN doctors d ON a.doctor_id = d.id
        JOIN departments dep ON a.department_id = dep.id
        WHERE a.appointment_date = ?
    """
    params = [date]

    if doctor_id:
        query += " AND a.doctor_id = ?"
        params.append(doctor_id)
    if department_id:
        query += " AND a.department_id = ?"
        params.append(department_id)
    if status:
        query += " AND a.status = ?"
        params.append(status)

    query += " ORDER BY COALESCE(a.priority, 0) DESC, a.queue_number ASC"
    rows = db.execute(query, params).fetchall()
    db.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/appointments/<int:appt_id>/status", methods=["PUT"])
@token_required
def update_appointment_status(uid, appt_id):
    data = request.get_json() or {}
    db = get_db()
    db.execute("UPDATE appointments SET status = ? WHERE id = ?", (data["status"], appt_id))
    db.commit()
    db.close()
    broadcast_queue_update()
    return jsonify({"message": "Status updated"})


@app.route("/api/appointments/<int:appt_id>/priority", methods=["PUT"])
@token_required
def update_appointment_priority(uid, appt_id):
    data = request.get_json() or {}
    plabel = (data.get("priority_label") or "normal").lower()
    if plabel not in PRIORITY_MAP:
        plabel = "normal"
    priority = PRIORITY_MAP[plabel]
    db = get_db()
    db.execute(
        "UPDATE appointments SET priority = ?, priority_label = ? WHERE id = ?",
        (priority, plabel, appt_id),
    )
    db.commit()
    db.close()
    broadcast_queue_update()
    return jsonify({"message": "Priority updated", "priority_label": plabel})


@app.route("/api/appointments/<int:appt_id>", methods=["DELETE"])
@token_required
def delete_appointment(uid, appt_id):
    db = get_db()
    db.execute("DELETE FROM appointments WHERE id = ?", (appt_id,))
    db.commit()
    db.close()
    broadcast_queue_update()
    return jsonify({"message": "Appointment deleted"})


@app.route("/api/queue/position", methods=["GET"])
def queue_position():
    """Estimated position and wait for a specific appointment (by id or phone+doctor+date+queue_number)."""
    db = get_db()
    appt_id = request.args.get("appointment_id", type=int)
    doctor_id = request.args.get("doctor_id", type=int)
    appt_date = request.args.get("date", datetime.date.today().isoformat())
    queue_number = request.args.get("queue_number", type=int)
    phone = request.args.get("phone", "").strip()

    if appt_id:
        target = db.execute(
            """
            SELECT a.*, d.avg_consult_minutes, d.slot_minutes
            FROM appointments a JOIN doctors d ON a.doctor_id = d.id
            WHERE a.id = ?
            """,
            (appt_id,),
        ).fetchone()
    elif doctor_id and queue_number:
        q = """
            SELECT a.*, d.avg_consult_minutes, d.slot_minutes
            FROM appointments a JOIN doctors d ON a.doctor_id = d.id
            WHERE a.doctor_id = ? AND a.appointment_date = ? AND a.queue_number = ?
        """
        params = [doctor_id, appt_date, queue_number]
        if phone:
            q += " AND a.patient_phone = ?"
            params.append(phone)
        target = db.execute(q, params).fetchone()
    else:
        db.close()
        return jsonify({"error": "Provide appointment_id or doctor_id+queue_number (+ optional phone)"}), 400

    if not target:
        db.close()
        return jsonify({"error": "Appointment not found"}), 404

    target = dict(target)
    doc_id = target["doctor_id"]
    all_rows = db.execute(
        "SELECT id, queue_number, priority, status FROM appointments WHERE doctor_id = ? AND appointment_date = ?",
        (doc_id, target["appointment_date"]),
    ).fetchall()
    all_list = [dict(r) for r in all_rows]
    db.close()

    pos, ahead = position_in_smart_queue(target, all_list)
    avg = int(target.get("avg_consult_minutes") or target.get("slot_minutes") or 15)
    eta = estimate_wait_minutes(ahead, avg, int(target.get("slot_minutes") or 15))

    return jsonify(
        {
            "appointment_id": target["id"],
            "queue_number": target["queue_number"],
            "status": target["status"],
            "priority_label": target.get("priority_label", "normal"),
            "position_in_queue": pos,
            "ahead": ahead,
            "estimated_wait_minutes": eta,
        }
    )


@app.route("/api/queue/status", methods=["GET"])
def queue_status():
    date = request.args.get("date", datetime.date.today().isoformat())
    db = get_db()
    rows = db.execute(
        """
        SELECT
            d.id as doctor_id,
            d.name as doctor_name,
            d.avg_consult_minutes,
            d.slot_minutes,
            dep.name as department_name,
            dep.floor,
            COUNT(a.id) as total_patients,
            SUM(CASE WHEN a.status = 'waiting' THEN 1 ELSE 0 END) as waiting,
            SUM(CASE WHEN a.status = 'in-progress' THEN 1 ELSE 0 END) as in_progress,
            SUM(CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END) as completed,
            MIN(CASE WHEN a.status = 'waiting' THEN a.queue_number END) as min_waiting_q,
            MIN(CASE WHEN a.status = 'in-progress' THEN a.queue_number END) as serving_number
        FROM doctors d
        JOIN departments dep ON d.department_id = dep.id
        LEFT JOIN appointments a ON a.doctor_id = d.id AND a.appointment_date = ?
        WHERE d.is_active = 1
        GROUP BY d.id
        ORDER BY dep.name, d.name
    """,
        (date,),
    ).fetchall()

    result = []
    for r in rows:
        item = dict(r)
        doc_id = item["doctor_id"]
        appts = db.execute(
            "SELECT id, queue_number, priority, status FROM appointments WHERE doctor_id = ? AND appointment_date = ?",
            (doc_id, date),
        ).fetchall()
        alist = [dict(x) for x in appts]
        waiting_sorted = sort_waiting_appointments(alist)
        item["next_queue_number"] = waiting_sorted[0]["queue_number"] if waiting_sorted else None
        item["current_number"] = item["min_waiting_q"]
        inprog = [x for x in alist if x["status"] == "in-progress"]
        if inprog:
            item["serving_number"] = min(x["queue_number"] for x in inprog)
        avg = int(item.get("avg_consult_minutes") or item.get("slot_minutes") or 15)
        wcount = item["waiting"] or 0
        item["estimated_next_wait_minutes"] = estimate_wait_minutes(max(0, wcount - 1), avg, int(item.get("slot_minutes") or 15)) if wcount else 0
        result.append(item)

    db.close()
    return jsonify(result)


@app.route("/api/admin/stats", methods=["GET"])
@token_required
def admin_stats(uid):
    today = datetime.date.today().isoformat()
    db = get_db()
    total_today = db.execute("SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ?", (today,)).fetchone()["c"]
    waiting = db.execute("SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ? AND status = 'waiting'", (today,)).fetchone()["c"]
    in_progress = db.execute("SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ? AND status = 'in-progress'", (today,)).fetchone()["c"]
    completed = db.execute("SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ? AND status = 'completed'", (today,)).fetchone()["c"]
    doctors_count = db.execute("SELECT COUNT(*) as c FROM doctors WHERE is_active = 1").fetchone()["c"]
    dept_count = db.execute("SELECT COUNT(*) as c FROM departments WHERE is_active = 1").fetchone()["c"]
    db.close()
    return jsonify(
        {
            "total_today": total_today,
            "waiting": waiting,
            "in_progress": in_progress,
            "completed": completed,
            "active_doctors": doctors_count,
            "active_departments": dept_count,
        }
    )


@app.route("/api/public/stats", methods=["GET"])
def public_stats():
    today = datetime.date.today().isoformat()
    db = get_db()
    total_today = db.execute("SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ?", (today,)).fetchone()["c"]
    completed = db.execute("SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ? AND status = 'completed'", (today,)).fetchone()["c"]
    doctors_count = db.execute("SELECT COUNT(*) as c FROM doctors WHERE is_active = 1").fetchone()["c"]
    dept_count = db.execute("SELECT COUNT(*) as c FROM departments WHERE is_active = 1").fetchone()["c"]
    db.close()
    return jsonify(
        {
            "appointments_today": total_today,
            "completed_today": completed,
            "doctors": doctors_count,
            "departments": dept_count,
        }
    )


# ══════════════════════════════════════════════════════════════════════════════
#  STATIC CATCH-ALL (must be registered last so /api/* and /socket.io win)
# ══════════════════════════════════════════════════════════════════════════════
@app.route("/<path:path>")
def serve_static(path):
    # Never serve SPA fallback for unknown /api/* URLs
    if path.startswith("api/") or path.startswith("socket.io/"):
        abort(404)
    full = os.path.join(app.static_folder, path)
    if os.path.isfile(full):
        return send_from_directory(app.static_folder, path)
    if os.path.isfile(full + ".html"):
        return send_from_directory(app.static_folder, path + ".html")
    if os.path.splitext(path)[1]:
        abort(404)
    return send_from_directory(app.static_folder, "index.html")


ensure_db()

# ══════════════════════════════════════════════════════════════════════════════
if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "1").lower() not in {"0", "false", "no"}
    socketio.run(app, host=host, debug=debug, port=port, allow_unsafe_werkzeug=True)

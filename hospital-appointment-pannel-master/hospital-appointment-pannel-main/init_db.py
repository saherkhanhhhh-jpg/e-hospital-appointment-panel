"""
Database initialization script.
Creates tables and seeds sample data (departments, doctors, admin user).
"""
import sqlite3
import os
from werkzeug.security import generate_password_hash

DB_PATH = os.path.join(os.path.dirname(__file__), "clinic.db")


def migrate_db(conn):
    """Add columns introduced after first release (SQLite ALTER)."""
    c = conn.cursor()

    def cols(table):
        return {row[1] for row in c.execute(f"PRAGMA table_info({table})").fetchall()}

    dcols = cols("doctors")
    if "slot_minutes" not in dcols:
        c.execute("ALTER TABLE doctors ADD COLUMN slot_minutes INTEGER DEFAULT 15")
    if "work_start" not in dcols:
        c.execute("ALTER TABLE doctors ADD COLUMN work_start TEXT DEFAULT '09:00'")
    if "work_end" not in dcols:
        c.execute("ALTER TABLE doctors ADD COLUMN work_end TEXT DEFAULT '17:00'")
    if "avg_consult_minutes" not in dcols:
        c.execute("ALTER TABLE doctors ADD COLUMN avg_consult_minutes INTEGER DEFAULT 15")

    acols = cols("appointments")
    if "priority" not in acols:
        c.execute("ALTER TABLE appointments ADD COLUMN priority INTEGER DEFAULT 0")
    if "priority_label" not in acols:
        c.execute("ALTER TABLE appointments ADD COLUMN priority_label TEXT DEFAULT 'normal'")

    conn.commit()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()

    # --- Tables ---
    c.execute("""
        CREATE TABLE IF NOT EXISTS admin_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    c.execute("""
        CREATE TABLE IF NOT EXISTS departments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            description TEXT,
            floor TEXT,
            is_active INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    c.execute("""
        CREATE TABLE IF NOT EXISTS doctors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            specialization TEXT,
            department_id INTEGER NOT NULL,
            availability TEXT DEFAULT 'Available',
            phone TEXT,
            email TEXT,
            slot_minutes INTEGER DEFAULT 15,
            work_start TEXT DEFAULT '09:00',
            work_end TEXT DEFAULT '17:00',
            avg_consult_minutes INTEGER DEFAULT 15,
            is_active INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (department_id) REFERENCES departments(id)
        )
    """)

    c.execute("""
        CREATE TABLE IF NOT EXISTS appointments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_name TEXT NOT NULL,
            patient_phone TEXT NOT NULL,
            patient_email TEXT,
            department_id INTEGER NOT NULL,
            doctor_id INTEGER NOT NULL,
            appointment_date TEXT NOT NULL,
            appointment_time TEXT NOT NULL,
            queue_number INTEGER,
            priority INTEGER DEFAULT 0,
            priority_label TEXT DEFAULT 'normal',
            status TEXT DEFAULT 'waiting',
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (department_id) REFERENCES departments(id),
            FOREIGN KEY (doctor_id) REFERENCES doctors(id)
        )
    """)

    # --- Seed admin ---
    existing = c.execute("SELECT id FROM admin_users WHERE username = 'admin'").fetchone()
    if not existing:
        c.execute(
            "INSERT INTO admin_users (username, password_hash) VALUES (?, ?)",
            ("admin", generate_password_hash("admin123")),
        )
        print("[OK] Admin user created  (username: admin / password: admin123)")

    # --- Seed departments ---
    departments = [
        ("General Medicine", "Primary care and internal medicine", "Ground Floor"),
        ("Cardiology", "Heart and cardiovascular system", "1st Floor"),
        ("Orthopedics", "Bones, joints and muscles", "2nd Floor"),
        ("Pediatrics", "Children's healthcare", "1st Floor"),
        ("Dermatology", "Skin, hair and nail care", "Ground Floor"),
        ("ENT", "Ear, nose and throat", "2nd Floor"),
    ]
    for name, desc, floor in departments:
        existing = c.execute("SELECT id FROM departments WHERE name = ?", (name,)).fetchone()
        if not existing:
            c.execute(
                "INSERT INTO departments (name, description, floor) VALUES (?, ?, ?)",
                (name, desc, floor),
            )

    # --- Seed doctors ---
    doctors = [
        ("Dr. Sarah Johnson", "General Physician", 1, "Available", "555-0101", "sarah@clinic.com"),
        ("Dr. Michael Chen", "Cardiologist", 2, "Available", "555-0102", "michael@clinic.com"),
        ("Dr. Emily Davis", "Orthopedic Surgeon", 3, "Available", "555-0103", "emily@clinic.com"),
        ("Dr. James Wilson", "Pediatrician", 4, "Available", "555-0104", "james@clinic.com"),
        ("Dr. Priya Sharma", "Dermatologist", 5, "Available", "555-0105", "priya@clinic.com"),
        ("Dr. Robert Lee", "ENT Specialist", 6, "Available", "555-0106", "robert@clinic.com"),
        ("Dr. Anita Patel", "General Physician", 1, "Available", "555-0107", "anita@clinic.com"),
        ("Dr. David Kim", "Cardiologist", 2, "Available", "555-0108", "david@clinic.com"),
    ]
    for name, spec, dept_id, avail, phone, email in doctors:
        existing = c.execute("SELECT id FROM doctors WHERE name = ? AND department_id = ?", (name, dept_id)).fetchone()
        if not existing:
            c.execute(
                "INSERT INTO doctors (name, specialization, department_id, availability, phone, email) VALUES (?, ?, ?, ?, ?, ?)",
                (name, spec, dept_id, avail, phone, email),
            )

    migrate_db(conn)
    conn.commit()
    conn.close()
    print("[OK] Database initialized successfully at", DB_PATH)


if __name__ == "__main__":
    init_db()

# 🏥 Eharkhan Hospital — Smart Appointment Queue

A full-stack web application for booking appointments, viewing real-time queue status, and managing doctors/departments through a secure admin panel.

![Landing Page](https://img.shields.io/badge/Status-Live-brightgreen) ![Python](https://img.shields.io/badge/Python-Flask-blue) ![License](https://img.shields.io/badge/License-MIT-yellow)

## ✨ Features

- **📅 Online Booking** — Multi-step appointment booking (Department → Doctor → Date/Time → Confirm)
- **📊 Real-Time Queue Board** — Live queue status with auto-refresh every 5 seconds
- **🔐 Secure Admin Panel** — JWT-based authentication for admin access
- **🩺 Doctor Management** — Add, edit, delete doctors with department assignment
- **🏥 Department Management** — Full CRUD for hospital departments
- **📋 Queue Management** — Update appointment statuses in real-time (Waiting → In Progress → Completed)

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | HTML5, CSS3, JavaScript |
| Backend | Python (Flask) |
| Database | SQLite |
| Auth | JWT (PyJWT) |
| Design | Dark Glassmorphism, Inter Font |

## 🚀 Getting Started

### Prerequisites
- Python 3.8+

### Installation

```bash
# Clone the repository
git clone https://github.com/YOUR_USERNAME/eharkhan-hospital.git
cd eharkhan-hospital

# Install dependencies
pip install -r requirements.txt

# Initialize the database (creates tables + sample data)
python init_db.py

# Start the server
python app.py
```

Open **http://127.0.0.1:5000** in your browser.

### Admin Login

| Username | Password |
|----------|----------|
| `admin` | `admin123` |

## 📁 Project Structure

```
├── app.py                      # Flask API server
├── init_db.py                  # Database initialization + seed data
├── requirements.txt            # Python dependencies
└── static/
    ├── css/style.css           # Design system (dark glassmorphism)
    ├── js/app.js               # Client-side logic
    ├── index.html              # Landing page
    ├── book.html               # Multi-step booking wizard
    ├── queue.html              # Real-time queue status board
    └── admin/
        ├── login.html          # Admin login
        └── dashboard.html      # Admin dashboard
```

## 📡 API Endpoints

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/admin/login` | ❌ | Admin login, returns JWT |
| GET | `/api/admin/stats` | ✅ | Dashboard statistics |
| GET | `/api/departments` | ❌ | List departments |
| POST | `/api/departments` | ✅ | Create department |
| PUT | `/api/departments/:id` | ✅ | Update department |
| DELETE | `/api/departments/:id` | ✅ | Delete department |
| GET | `/api/doctors` | ❌ | List doctors |
| POST | `/api/doctors` | ✅ | Add doctor |
| PUT | `/api/doctors/:id` | ✅ | Update doctor |
| DELETE | `/api/doctors/:id` | ✅ | Delete doctor |
| POST | `/api/appointments` | ❌ | Book appointment |
| GET | `/api/appointments` | ❌ | List appointments |
| PUT | `/api/appointments/:id/status` | ✅ | Update status |
| GET | `/api/queue/status` | ❌ | Queue board data |

## 🎨 Design

- **Theme**: Dark glassmorphism with navy backgrounds
- **Colors**: Teal/cyan gradient accents (`#00d4aa` → `#00b4d8`)
- **Typography**: Inter (Google Fonts)
- **Effects**: Frosted glass cards, glow shadows, smooth animations

## 📄 License

This project is open source and available under the [MIT License](LICENSE).

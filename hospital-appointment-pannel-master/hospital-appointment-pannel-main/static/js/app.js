/* ══════════════════════════════════════════════════════════════════════════
   Smart Appointment Queue — Client-Side Logic
   ══════════════════════════════════════════════════════════════════════════ */

const API = '';  // same origin

// ── Helpers ─────────────────────────────────────────────────────────────────
function getStorage(name) {
  try {
    return typeof window !== 'undefined' ? window[name] : null;
  } catch (e) {
    return null;
  }
}

const safeLocalStorage = getStorage('localStorage');
const safeSessionStorage = getStorage('sessionStorage');

function getStoredValue(storage, key) {
  try {
    return storage ? storage.getItem(key) : null;
  } catch (e) {
    return null;
  }
}

function setStoredValue(storage, key, value) {
  try {
    if (storage) storage.setItem(key, value);
  } catch (e) {
    // Ignore storage failures on restrictive mobile browsers.
  }
}

function removeStoredValue(storage, key) {
  try {
    if (storage) storage.removeItem(key);
  } catch (e) {
    // Ignore storage failures on restrictive mobile browsers.
  }
}

function getToken() { return getStoredValue(safeLocalStorage, 'admin_token'); }
function setToken(t) { setStoredValue(safeLocalStorage, 'admin_token', t); }
function clearToken() {
  removeStoredValue(safeLocalStorage, 'admin_token');
  removeStoredValue(safeLocalStorage, 'admin_user');
}

function authHeaders() {
  const t = getToken();
  return t ? { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + t } : { 'Content-Type': 'application/json' };
}

async function api(path, opts = {}) {
  const headers = { ...authHeaders(), ...(opts.headers || {}) };
  if (typeof FormData !== 'undefined' && opts.body instanceof FormData) {
    delete headers['Content-Type'];
  }
  const res = await fetch(API + path, {
    ...opts,
    headers,
  });
  const ct = res.headers.get('content-type') || '';
  let data;
  if (ct.includes('application/json')) {
    data = await res.json();
  } else {
    const text = await res.text();
    if (!res.ok) throw new Error(text || 'Request failed');
    return {};
  }
  if (!res.ok) throw new Error(data.error || data.message || 'Request failed');
  return data;
}

function initSocket(onQueueEvent) {
  if (typeof io === 'undefined') return null;
  try {
    const s = io({ transports: ['websocket', 'polling'] });
    s.on('queue_update', () => {
      if (typeof onQueueEvent === 'function') onQueueEvent();
    });
    return s;
  } catch (e) {
    console.warn('Socket.IO unavailable', e);
    return null;
  }
}

function showToast(msg, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

function formatDate(d) {
  const parsed = parseDateValue(d);
  if (!parsed) return d || '';
  return parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function parseDateValue(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getLocalISODate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
  });
}

function canUseNotifications() {
  return window.isSecureContext || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
}

// ══════════════════════════════════════════════════════════════════════════════
//  NAVBAR TOGGLE (mobile)
// ══════════════════════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.getElementById('navbar-toggle');
  const links = document.getElementById('navbar-links');
  if (toggle && links) {
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Toggle navigation');
    toggle.setAttribute('aria-controls', 'navbar-links');
    const setOpen = (open) => {
      links.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.body.classList.toggle('nav-open', open);
    };
    toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', (event) => {
      event.stopPropagation();
      setOpen(!links.classList.contains('open'));
    });
    links.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => setOpen(false));
    });
    document.addEventListener('click', (event) => {
      if (!links.classList.contains('open')) return;
      if (links.contains(event.target) || toggle.contains(event.target)) return;
      setOpen(false);
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 768) setOpen(false);
    });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
//  BOOKING PAGE
// ══════════════════════════════════════════════════════════════════════════════
const BookingApp = {
  currentStep: 1,
  selectedDept: null,
  selectedDoctor: null,
  departments: [],
  doctors: [],

  async init() {
    if (!document.getElementById('booking-form')) return;
    await this.loadDepartments();
    this.bindEvents();
    this.showStep(1);
  },

  async loadSlots() {
    const dateEl = document.getElementById('appt-date');
    const sel = document.getElementById('appt-time');
    if (!dateEl || !sel || !this.selectedDoctor) return;
    const date = dateEl.value;
    if (!date) {
      sel.innerHTML = '<option value="">Select a date first</option>';
      return;
    }
    sel.innerHTML = '<option value="">Loading...</option>';
    try {
      const res = await api('/api/doctors/' + this.selectedDoctor + '/slots?date=' + encodeURIComponent(date));
      const slots = res.slots || [];
      if (slots.length === 0) {
        sel.innerHTML = '<option value="">No slots</option>';
        return;
      }
      sel.innerHTML = '<option value="">Select time</option>' +
        slots.map(s => {
          const dis = s.available ? '' : ' (full)';
          return '<option value="' + s.time.replace(/"/g, '&quot;') + '"' + (s.available ? '' : ' disabled') + '>' + s.time + dis + '</option>';
        }).join('');
    } catch (e) {
      sel.innerHTML = '<option value="">Could not load slots</option>';
      showToast(e.message || 'Slots failed', 'error');
    }
  },

  async loadDepartments() {
    try {
      this.departments = await api('/api/departments');
      const grid = document.getElementById('dept-grid');
      if (!grid) return;
      if (this.departments.length === 0) {
        grid.innerHTML = '<div class="empty-state"><div class="empty-icon" aria-hidden="true"></div><p>No departments available yet</p></div>';
        return;
      }
      grid.innerHTML = this.departments.map(d => `
        <div class="selection-card" data-id="${d.id}" onclick="BookingApp.selectDept(${d.id})">
          <h4>${escapeHtml(d.name)}</h4>
          <p>${escapeHtml(d.floor || '')}</p>
        </div>
      `).join('');
    } catch (e) {
      showToast('Failed to load departments', 'error');
    }
  },

  async selectDept(id) {
    this.selectedDept = id;
    this.selectedDoctor = null;
    document.querySelectorAll('#dept-grid .selection-card').forEach(c => {
      c.classList.toggle('selected', parseInt(c.dataset.id) === id);
    });
    const timeSelect = document.getElementById('appt-time');
    if (timeSelect) timeSelect.innerHTML = '<option value="">Pick a doctor &amp; date first</option>';
    // Load doctors for this dept
    try {
      this.doctors = await api('/api/doctors?department_id=' + id);
      const grid = document.getElementById('doctor-grid');
      if (!grid) return;
      if (this.doctors.length === 0) {
        grid.innerHTML = '<p style="color:var(--text-muted)">No doctors are available in this department right now</p>';
        return;
      }
      grid.innerHTML = this.doctors.map(d => `
        <div class="selection-card" data-id="${d.id}" onclick="BookingApp.selectDoctor(${d.id})">
          <h4>${escapeHtml(d.name)}</h4>
          <p>${escapeHtml(d.specialization || '')}</p>
        </div>
      `).join('');
    } catch (e) {
      showToast('Failed to load doctors', 'error');
    }
  },

  selectDoctor(id) {
    this.selectedDoctor = id;
    document.querySelectorAll('#doctor-grid .selection-card').forEach(c => {
      c.classList.toggle('selected', parseInt(c.dataset.id) === id);
    });
    const dateInput = document.getElementById('appt-date');
    if (dateInput && dateInput.value) this.loadSlots();
  },

  showStep(n) {
    this.currentStep = n;
    document.querySelectorAll('.booking-step-content').forEach(el => el.classList.remove('active'));
    const target = document.getElementById('step-' + n);
    if (target) target.classList.add('active');

    // Update step indicators
    document.querySelectorAll('.step').forEach((el, i) => {
      el.classList.remove('active', 'completed');
      if (i + 1 === n) el.classList.add('active');
      else if (i + 1 < n) el.classList.add('completed');
    });
    document.querySelectorAll('.step-line').forEach((el, i) => {
      el.classList.toggle('active', i + 1 < n);
    });
  },

  async nextStep() {
    if (this.currentStep === 1 && !this.selectedDept) {
      showToast('Please select a department', 'error');
      return;
    }
    if (this.currentStep === 2 && !this.selectedDoctor) {
      showToast('Please select a doctor', 'error');
      return;
    }
    if (this.currentStep === 3) {
      const date = document.getElementById('appt-date').value;
      const time = document.getElementById('appt-time').value;
      if (!date || !time) {
        showToast('Please select date and time', 'error');
        return;
      }
    }
    if (this.currentStep === 2) {
      await this.loadSlots();
    }
    if (this.currentStep < 4) {
      this.showStep(this.currentStep + 1);
    }
  },

  prevStep() {
    if (this.currentStep > 1) {
      this.showStep(this.currentStep - 1);
    }
  },

  async submit() {
    const name = document.getElementById('patient-name').value.trim();
    const phone = document.getElementById('patient-phone').value.trim();
    const email = document.getElementById('patient-email').value.trim();
    const date = document.getElementById('appt-date').value;
    const time = document.getElementById('appt-time').value;
    const notes = document.getElementById('patient-notes').value.trim();
    const prioEl = document.getElementById('priority-label');
    const priority_label = prioEl ? prioEl.value : 'normal';
    const submitBtn = document.getElementById('submit-booking-btn');

    if (!this.selectedDept || !this.selectedDoctor || !date || !time) {
      showToast('Please complete all booking steps', 'error');
      return;
    }

    if (!name || !phone) {
      showToast('Name and phone are required', 'error');
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.dataset.label = submitBtn.textContent;
      submitBtn.textContent = 'Booking...';
    }

    try {
      const result = await api('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patient_name: name,
          patient_phone: phone,
          patient_email: email,
          department_id: this.selectedDept,
          doctor_id: this.selectedDoctor,
          appointment_date: date,
          appointment_time: time,
          notes: notes,
          priority_label: priority_label,
        }),
      });

      // Show success
      const doctor = this.doctors.find(d => d.id === this.selectedDoctor);
      const dept = this.departments.find(d => d.id === this.selectedDept);
      document.getElementById('success-queue-num').textContent = '#' + result.queue_number;
      document.getElementById('success-doctor').textContent = doctor ? doctor.name : '';
      document.getElementById('success-dept').textContent = dept ? dept.name : '';
      document.getElementById('success-date').textContent = formatDate(date) + ' at ' + time;
      if (result.id) {
        setStoredValue(safeSessionStorage, 'lastAppointmentId', String(result.id));
        const tl = document.getElementById('success-track-link');
        if (tl) tl.href = '/queue.html?aid=' + encodeURIComponent(result.id);
      }
      this.showStep(5);
      showToast('Appointment booked successfully!');
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = submitBtn.dataset.label || 'Confirm Booking';
      }
    }
  },

  bindEvents() {
    const dateInput = document.getElementById('appt-date');
    if (dateInput) {
      const today = getLocalISODate();
      dateInput.min = today;
      if (!dateInput.value || dateInput.value < today) {
        dateInput.value = today;
      }
      dateInput.addEventListener('change', () => {
        if (this.selectedDoctor) this.loadSlots();
      });
    }
  }
};

// ══════════════════════════════════════════════════════════════════════════════
//  QUEUE STATUS PAGE
// ══════════════════════════════════════════════════════════════════════════════
const QueueApp = {
  refreshInterval: null,
  socket: null,

  async init() {
    if (!document.getElementById('queue-board')) return;
    await this.loadQueue();
    this.refreshInterval = setInterval(() => this.loadQueue(), 8000);
    this.socket = initSocket(() => this.loadQueue());
    await TrackApp.init();
  },

  async loadQueue() {
    try {
      const data = await api('/api/queue/status');
      const board = document.getElementById('queue-board');
      if (!board) return;

      if (data.length === 0) {
        board.innerHTML = '<div class="empty-state"><div class="empty-icon" aria-hidden="true">📋</div><p>No queue data available</p></div>';
        return;
      }

      board.innerHTML = data.map(q => {
        const total = q.total_patients || 0;
        const completed = q.completed || 0;
        const progress = total > 0 ? Math.round((completed / total) * 100) : 0;
        const serving = q.serving_number != null ? q.serving_number : '--';
        const waiting = q.waiting || 0;
        const eta = q.estimated_next_wait_minutes != null ? q.estimated_next_wait_minutes : 0;
        const nextQ = q.next_queue_number != null ? q.next_queue_number : '--';

        const doctorName = escapeHtml(q.doctor_name);
        const deptName = escapeHtml(q.department_name);
        const floor = escapeHtml(q.floor || 'N/A');

        return `
          <article class="queue-card">
            <div class="queue-card-header">
              <h4>${doctorName}</h4>
              <span class="dept-tag">${deptName}</span>
            </div>
            <div class="queue-card-body">
              <div class="queue-numbers">
                <div class="queue-num-block">
                  <div class="label">Now serving</div>
                  <div class="number serving" aria-live="polite">${serving}</div>
                </div>
                <div class="queue-num-block">
                  <div class="label">Next #</div>
                  <div class="number">${nextQ}</div>
                </div>
                <div class="queue-num-block">
                  <div class="label">Waiting</div>
                  <div class="number waiting-num">${waiting}</div>
                </div>
                <div class="queue-num-block">
                  <div class="label">Est. wait</div>
                  <div class="number eta-num">~${eta} min</div>
                </div>
              </div>
              <div class="queue-progress" role="progressbar" aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100">
                <div class="queue-progress-bar" style="width: ${progress}%"></div>
              </div>
              <p class="queue-meta">Completed: ${completed} - Total today: ${total}</p>
            </div>
            <div class="queue-card-footer">
              <span>Floor: ${floor}</span>
            </div>
          </article>
        `;
      }).join('');
    } catch (e) {
      console.error('Queue refresh failed', e);
      const board = document.getElementById('queue-board');
      if (board) {
        board.innerHTML = '<div class="empty-state"><div class="empty-icon" aria-hidden="true"></div><p>Could not load queue data. Please refresh.</p></div>';
      }
    }
  }
};

const TrackApp = {
  pollTimer: null,

  async init() {
    const form = document.getElementById('track-form');
    if (!form) return;
    const sel = document.getElementById('track-doctor-id');
    if (sel) {
      try {
        const docs = await api('/api/doctors');
        sel.innerHTML = '<option value="">Select doctor (optional)</option>' +
          docs.map(d => '<option value="' + d.id + '">' + escapeHtml(d.name) + '</option>').join('');
      } catch (e) { /* ignore */ }
    }
    form.addEventListener('submit', (e) => this.onSubmit(e));
    const params = new URLSearchParams(window.location.search);
    const aid = params.get('aid') || getStoredValue(safeSessionStorage, 'lastAppointmentId');
    if (aid) {
      const hid = document.getElementById('track-appointment-id');
      if (hid) hid.value = aid;
      this.refresh();
    }
  },

  async onSubmit(e) {
    e.preventDefault();
    await this.refresh();
  },

  async refresh() {
    const aid = document.getElementById('track-appointment-id') && document.getElementById('track-appointment-id').value.trim();
    const docEl = document.getElementById('track-doctor-id');
    const doc = docEl ? docEl.value.trim() : '';
    const qn = document.getElementById('track-queue-num') && document.getElementById('track-queue-num').value.trim();
    const phone = document.getElementById('track-phone') && document.getElementById('track-phone').value.trim();
    const out = document.getElementById('track-result');
    if (!out) return;

    let url = '';
    if (aid) {
      url = '/api/queue/position?appointment_id=' + encodeURIComponent(aid);
    } else if (doc && qn) {
      url = '/api/queue/position?doctor_id=' + encodeURIComponent(doc) + '&queue_number=' + encodeURIComponent(qn) + '&date=' + encodeURIComponent(getLocalISODate());
      if (phone) url += '&phone=' + encodeURIComponent(phone);
    } else {
      out.innerHTML = '<p class="track-hint">Enter your appointment ID (from confirmation) or doctor ID + queue #.</p>';
      return;
    }

    try {
      const p = await api(url);
      const st = p.status || '';
      out.innerHTML = `
        <div class="track-result-inner">
          <p><strong>Queue #${p.queue_number}</strong> - ${p.priority_label || 'normal'} priority</p>
          <p>Status: <span class="badge badge-${st === 'waiting' ? 'waiting' : st === 'in-progress' ? 'in-progress' : st === 'completed' ? 'completed' : 'cancelled'}">${st}</span></p>
          <p>Position in line: <strong>${p.position_in_queue || '--'}</strong> - Ahead: ${p.ahead != null ? p.ahead : '--'}</p>
          <p>Estimated wait: <strong>~${p.estimated_wait_minutes != null ? p.estimated_wait_minutes : '--'} min</strong></p>
        </div>
      `;
      if (st === 'waiting' && 'Notification' in window && Notification.permission === 'granted') {
        if (p.ahead === 0) {
          new Notification('Your turn is soon', { body: 'Please proceed to the desk for queue #' + p.queue_number });
        }
      }
    } catch (err) {
      out.innerHTML = '<p class="track-error">' + (err.message || 'Could not load status') + '</p>';
    }
  },

  requestNotify() {
    if (!('Notification' in window)) {
      showToast('Notifications not supported on this browser', 'error');
      return;
    }
    if (!canUseNotifications()) {
      showToast('Notifications need HTTPS or localhost on mobile browsers', 'info');
      return;
    }
    Notification.requestPermission().then(perm => {
      showToast(perm === 'granted' ? 'Notifications enabled' : 'Notifications not allowed', perm === 'granted' ? 'success' : 'info');
    });
  }
};

// ══════════════════════════════════════════════════════════════════════════════
//  ADMIN LOGIN
// ══════════════════════════════════════════════════════════════════════════════
const LoginApp = {
  init() {
    const form = document.getElementById('login-form');
    if (!form) return;
    // If already logged in, redirect
    if (getToken()) {
      window.location.href = '/admin/dashboard.html';
      return;
    }
    form.addEventListener('submit', (e) => this.handleLogin(e));
  },

  async handleLogin(e) {
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    const errorEl = document.getElementById('login-error');

    try {
      const data = await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setToken(data.token);
      setStoredValue(safeLocalStorage, 'admin_user', data.username);
      window.location.href = '/admin/dashboard.html';
    } catch (e) {
      if (errorEl) {
        errorEl.textContent = e.message || 'Invalid credentials';
        errorEl.style.display = 'block';
      }
    }
  }
};

// ══════════════════════════════════════════════════════════════════════════════
//  ADMIN DASHBOARD
// ══════════════════════════════════════════════════════════════════════════════
const AdminApp = {
  currentPanel: 'dashboard',
  departments: [],
  doctors: [],
  appointments: [],
  editingDoctor: null,
  editingDept: null,

  init() {
    if (!document.getElementById('admin-app')) return;
    if (!getToken()) {
      window.location.href = '/admin/login.html';
      return;
    }

    // Display username
    const userEl = document.getElementById('admin-username');
    if (userEl) userEl.textContent = getStoredValue(safeLocalStorage, 'admin_user') || 'Admin';

    this.bindChrome();
    this.bindNav();
    this.bindModals();
    this.loadStats();
    this.loadDepartments();
    this.loadDoctors();
    this.loadAppointments();
    this.showPanel('dashboard');

    this.socket = initSocket(() => {
      if (this.currentPanel === 'queue') this.loadAppointments();
      this.loadStats();
    });
    setInterval(() => {
      if (this.currentPanel === 'queue') this.loadAppointments();
    }, 8000);
  },

  bindChrome() {
    const toggle = document.getElementById('sidebar-toggle');
    const sidebar = document.getElementById('sidebar');
    const sync = () => {
      if (!toggle) return;
      const isMobile = window.innerWidth <= 768;
      toggle.style.display = isMobile ? 'inline-flex' : 'none';
      if (!isMobile && sidebar) {
        sidebar.classList.remove('open');
      }
      toggle.setAttribute('aria-expanded', sidebar && sidebar.classList.contains('open') ? 'true' : 'false');
    };

    if (toggle && sidebar) {
      toggle.onclick = null;
      toggle.type = 'button';
      toggle.setAttribute('aria-label', 'Toggle sidebar');
      toggle.setAttribute('aria-controls', 'sidebar');
      toggle.addEventListener('click', () => {
        const isOpen = sidebar.classList.toggle('open');
        toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });
      document.addEventListener('click', (event) => {
        if (window.innerWidth > 768 || !sidebar.classList.contains('open')) return;
        if (sidebar.contains(event.target) || toggle.contains(event.target)) return;
        sidebar.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    }

    window.addEventListener('resize', sync);
    sync();
  },

  bindNav() {
    document.querySelectorAll('[data-panel]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        this.showPanel(link.dataset.panel);
        const sidebar = document.getElementById('sidebar');
        const toggle = document.getElementById('sidebar-toggle');
        if (window.innerWidth <= 768 && sidebar) {
          sidebar.classList.remove('open');
          if (toggle) toggle.setAttribute('aria-expanded', 'false');
        }
      });
    });
  },

  bindModals() {
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (event) => {
        if (event.target !== overlay) return;
        if (overlay.id === 'doctor-modal') this.closeDoctorModal();
        if (overlay.id === 'dept-modal') this.closeDeptModal();
      });
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      this.closeDoctorModal();
      this.closeDeptModal();
    });
  },

  showPanel(name) {
    this.currentPanel = name;
    document.querySelectorAll('.admin-panel').forEach(p => p.classList.remove('active'));
    const panel = document.getElementById('panel-' + name);
    if (panel) panel.classList.add('active');

    document.querySelectorAll('[data-panel]').forEach(l => {
      l.classList.toggle('active', l.dataset.panel === name);
    });

    // Update header title
    const titles = { dashboard: 'Dashboard', doctors: 'Manage Doctors', departments: 'Manage Departments', queue: 'Queue Management' };
    const h = document.getElementById('panel-title');
    if (h) h.textContent = titles[name] || 'Dashboard';
  },

  // ── Stats ──────────────────────────────────────────────────────────────
  async loadStats() {
    try {
      const s = await api('/api/admin/stats');
      document.getElementById('stat-total').textContent = s.total_today;
      document.getElementById('stat-waiting').textContent = s.waiting;
      document.getElementById('stat-progress').textContent = s.in_progress;
      document.getElementById('stat-completed').textContent = s.completed;
      document.getElementById('stat-doctors').textContent = s.active_doctors;
      document.getElementById('stat-depts').textContent = s.active_departments;
    } catch (e) {
      console.error('Stats failed', e);
    }
  },

  // ── Departments ────────────────────────────────────────────────────────
  async loadDepartments() {
    try {
      this.departments = await api('/api/departments');
      this.renderDeptTable();
      this.updateDeptSelects();
    } catch (e) {
      console.error('Dept load failed', e);
    }
  },

  renderDeptTable() {
    const tbody = document.getElementById('dept-tbody');
    if (!tbody) return;
    if (this.departments.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center" style="padding:40px;color:var(--text-muted)">No departments found</td></tr>';
      return;
    }
    tbody.innerHTML = this.departments.map(d => `
      <tr>
        <td style="color:var(--text-primary);font-weight:600">${d.name}</td>
        <td>${d.description || '-'}</td>
        <td>${d.floor || '-'}</td>
        <td><span class="badge badge-available">Active</span></td>
        <td class="actions">
          <button class="btn btn-secondary btn-sm" onclick="AdminApp.editDept(${d.id})">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="AdminApp.deleteDept(${d.id})">Delete</button>
        </td>
      </tr>
    `).join('');
  },

  updateDeptSelects() {
    const selects = document.querySelectorAll('.dept-select');
    selects.forEach(sel => {
      const val = sel.value;
      sel.innerHTML = '<option value="">Select Department</option>' +
        this.departments.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
      if (val) sel.value = val;
    });
  },

  openDeptModal(editing = false) {
    const modal = document.getElementById('dept-modal');
    const title = document.getElementById('dept-modal-title');
    if (!modal) return;
    if (editing && this.editingDept) {
      title.textContent = 'Edit Department';
      document.getElementById('dept-name').value = this.editingDept.name;
      document.getElementById('dept-desc').value = this.editingDept.description || '';
      document.getElementById('dept-floor').value = this.editingDept.floor || '';
    } else {
      title.textContent = 'Add Department';
      document.getElementById('dept-name').value = '';
      document.getElementById('dept-desc').value = '';
      document.getElementById('dept-floor').value = '';
      this.editingDept = null;
    }
    modal.classList.add('active');
  },

  closeDeptModal() {
    const modal = document.getElementById('dept-modal');
    if (modal) modal.classList.remove('active');
    this.editingDept = null;
  },

  editDept(id) {
    this.editingDept = this.departments.find(d => d.id === id);
    this.openDeptModal(true);
  },

  async saveDept() {
    const name = document.getElementById('dept-name').value.trim();
    const desc = document.getElementById('dept-desc').value.trim();
    const floor = document.getElementById('dept-floor').value.trim();

    if (!name) { showToast('Department name is required', 'error'); return; }

    try {
      if (this.editingDept) {
        await api('/api/departments/' + this.editingDept.id, {
          method: 'PUT',
          body: JSON.stringify({ name, description: desc, floor, is_active: 1 }),
        });
        showToast('Department updated!');
      } else {
        await api('/api/departments', {
          method: 'POST',
          body: JSON.stringify({ name, description: desc, floor }),
        });
        showToast('Department created!');
      }
      this.closeDeptModal();
      await this.loadDepartments();
      this.loadStats();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },

  async deleteDept(id) {
    if (!confirm('Delete this department?')) return;
    try {
      await api('/api/departments/' + id, { method: 'DELETE' });
      showToast('Department deleted');
      await this.loadDepartments();
      this.loadStats();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },

  // ── Doctors ────────────────────────────────────────────────────────────
  async loadDoctors() {
    try {
      this.doctors = await api('/api/doctors');
      this.renderDoctorTable();
    } catch (e) {
      console.error('Doctor load failed', e);
    }
  },

  renderDoctorTable() {
    const tbody = document.getElementById('doctor-tbody');
    if (!tbody) return;
    if (this.doctors.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center" style="padding:40px;color:var(--text-muted)">No doctors found</td></tr>';
      return;
    }
    tbody.innerHTML = this.doctors.map(d => `
      <tr>
        <td style="color:var(--text-primary);font-weight:600">${d.name}</td>
        <td>${d.specialization || '-'}</td>
        <td>${d.department_name || '-'}</td>
        <td>${d.phone || '-'}</td>
        <td><span class="badge badge-${d.availability === 'Available' ? 'available' : 'unavailable'}">${d.availability}</span></td>
        <td class="actions">
          <button class="btn btn-secondary btn-sm" onclick="AdminApp.editDoctor(${d.id})">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="AdminApp.deleteDoctor(${d.id})">Delete</button>
        </td>
      </tr>
    `).join('');
  },

  openDoctorModal(editing = false) {
    const modal = document.getElementById('doctor-modal');
    const title = document.getElementById('doctor-modal-title');
    if (!modal) return;
    this.updateDeptSelects();
    if (editing && this.editingDoctor) {
      title.textContent = 'Edit Doctor';
      document.getElementById('doctor-name').value = this.editingDoctor.name;
      document.getElementById('doctor-spec').value = this.editingDoctor.specialization || '';
      document.getElementById('doctor-dept').value = this.editingDoctor.department_id;
      document.getElementById('doctor-phone').value = this.editingDoctor.phone || '';
      document.getElementById('doctor-email').value = this.editingDoctor.email || '';
      document.getElementById('doctor-avail').value = this.editingDoctor.availability || 'Available';
      document.getElementById('doctor-slot-min').value = this.editingDoctor.slot_minutes != null ? this.editingDoctor.slot_minutes : 15;
      document.getElementById('doctor-work-start').value = this.editingDoctor.work_start || '09:00';
      document.getElementById('doctor-work-end').value = this.editingDoctor.work_end || '17:00';
      document.getElementById('doctor-avg-consult').value = this.editingDoctor.avg_consult_minutes != null ? this.editingDoctor.avg_consult_minutes : 15;
    } else {
      title.textContent = 'Add Doctor';
      document.getElementById('doctor-name').value = '';
      document.getElementById('doctor-spec').value = '';
      document.getElementById('doctor-dept').value = '';
      document.getElementById('doctor-phone').value = '';
      document.getElementById('doctor-email').value = '';
      document.getElementById('doctor-avail').value = 'Available';
      document.getElementById('doctor-slot-min').value = '15';
      document.getElementById('doctor-work-start').value = '09:00';
      document.getElementById('doctor-work-end').value = '17:00';
      document.getElementById('doctor-avg-consult').value = '15';
      this.editingDoctor = null;
    }
    modal.classList.add('active');
  },

  closeDoctorModal() {
    const modal = document.getElementById('doctor-modal');
    if (modal) modal.classList.remove('active');
    this.editingDoctor = null;
  },

  editDoctor(id) {
    this.editingDoctor = this.doctors.find(d => d.id === id);
    this.openDoctorModal(true);
  },

  async saveDoctor() {
    const name = document.getElementById('doctor-name').value.trim();
    const spec = document.getElementById('doctor-spec').value.trim();
    const dept = document.getElementById('doctor-dept').value;
    const phone = document.getElementById('doctor-phone').value.trim();
    const email = document.getElementById('doctor-email').value.trim();
    const avail = document.getElementById('doctor-avail').value;
    const slot_minutes = parseInt(document.getElementById('doctor-slot-min').value, 10) || 15;
    const work_start = document.getElementById('doctor-work-start').value.trim() || '09:00';
    const work_end = document.getElementById('doctor-work-end').value.trim() || '17:00';
    const avg_consult_minutes = parseInt(document.getElementById('doctor-avg-consult').value, 10) || 15;

    if (!name || !dept) { showToast('Name and department are required', 'error'); return; }

    try {
      if (this.editingDoctor) {
        await api('/api/doctors/' + this.editingDoctor.id, {
          method: 'PUT',
          body: JSON.stringify({
            name, specialization: spec, department_id: parseInt(dept), phone, email, availability: avail, is_active: 1,
            slot_minutes, work_start, work_end, avg_consult_minutes,
          }),
        });
        showToast('Doctor updated!');
      } else {
        await api('/api/doctors', {
          method: 'POST',
          body: JSON.stringify({
            name, specialization: spec, department_id: parseInt(dept), phone, email, availability: avail,
            slot_minutes, work_start, work_end, avg_consult_minutes,
          }),
        });
        showToast('Doctor added!');
      }
      this.closeDoctorModal();
      await this.loadDoctors();
      this.loadStats();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },

  async deleteDoctor(id) {
    if (!confirm('Delete this doctor?')) return;
    try {
      await api('/api/doctors/' + id, { method: 'DELETE' });
      showToast('Doctor deleted');
      await this.loadDoctors();
      this.loadStats();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },

  // ── Queue / Appointments ───────────────────────────────────────────────
  async loadAppointments() {
    try {
      const today = getLocalISODate();
      this.appointments = await api('/api/appointments?date=' + today);
      this.renderQueueTable();
    } catch (e) {
      console.error('Appointments load failed', e);
    }
  },

  renderQueueTable() {
    const tbody = document.getElementById('queue-tbody');
    if (!tbody) return;
    if (this.appointments.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center" style="padding:40px;color:var(--text-muted)">No appointments today</td></tr>';
      return;
    }
    tbody.innerHTML = this.appointments.map(a => {
      const statusClass = a.status === 'waiting' ? 'badge-waiting' : a.status === 'in-progress' ? 'badge-in-progress' : a.status === 'completed' ? 'badge-completed' : 'badge-cancelled';
      const pl = a.priority_label || 'normal';
      return `
        <tr>
          <td style="color:var(--accent-teal);font-weight:800;font-size:1.1rem">#${a.queue_number}</td>
          <td style="color:var(--text-primary);font-weight:600">${a.patient_name}</td>
          <td>${a.doctor_name}</td>
          <td>${a.department_name}</td>
          <td>${a.appointment_time}</td>
          <td>
            <select class="form-control form-control-inline" onchange="AdminApp.setPriority(${a.id}, this.value)" aria-label="Priority for queue ${a.queue_number}">
              <option value="normal" ${pl === 'normal' ? 'selected' : ''}>Normal</option>
              <option value="vip" ${pl === 'vip' ? 'selected' : ''}>VIP</option>
              <option value="emergency" ${pl === 'emergency' ? 'selected' : ''}>Emergency</option>
            </select>
          </td>
          <td><span class="badge ${statusClass}">${a.status}</span></td>
          <td class="actions">
            ${a.status === 'waiting' ? `<button class="btn btn-primary btn-sm" onclick="AdminApp.updateStatus(${a.id}, 'in-progress')">Start</button>` : ''}
            ${a.status === 'in-progress' ? `<button class="btn btn-sm" style="background:var(--accent-emerald);color:#fff" onclick="AdminApp.updateStatus(${a.id}, 'completed')">Done</button>` : ''}
            ${a.status !== 'completed' ? `<button class="btn btn-danger btn-sm" onclick="AdminApp.updateStatus(${a.id}, 'cancelled')">Cancel</button>` : ''}
          </td>
        </tr>
      `;
    }).join('');
  },

  async setPriority(id, priority_label) {
    try {
      await api('/api/appointments/' + id + '/priority', {
        method: 'PUT',
        body: JSON.stringify({ priority_label }),
      });
      showToast('Priority updated');
      await this.loadAppointments();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },

  async updateStatus(id, status) {
    try {
      await api('/api/appointments/' + id + '/status', {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      showToast('Status updated to ' + status);
      await this.loadAppointments();
      this.loadStats();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },

  // ── Logout ─────────────────────────────────────────────────────────────
  logout() {
    clearToken();
    window.location.href = '/admin/login.html';
  }
};

// ── Init on page load ───────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  BookingApp.init();
  QueueApp.init();
  LoginApp.init();
  AdminApp.init();
});



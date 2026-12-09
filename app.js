import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  getDatabase,
  ref,
  get,
  set,
  update,
  remove
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyAyRLbJPVb8WeAOpv-dZN6R34kjpmFTxGI",
  authDomain: "jimpitan-91a6f.firebaseapp.com",
  databaseURL: "https://jimpitan-91a6f-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "jimpitan-91a6f",
  storageBucket: "jimpitan-91a6f.firebasestorage.app",
  messagingSenderId: "659141130811",
  appId: "1:659141130811:web:ecead5fdcc2358baa5ba1e",
  measurementId: "G-0MRHXCZ93S"
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const database = getDatabase(firebaseApp);
const staffApp = initializeApp(firebaseConfig, "rukunStaff");
const staffAuth = getAuth(staffApp);

"use strict";

(() => {

  const $ = (id) => document.getElementById(id);
  let registrationInProgress = false;
  const STORAGE_PREFIX = "rukun_";
  const COLLECTIONS = ["residents", "houses", "officers", "visits", "deposits", "expenses"];
  const WILAYAH = ["Kulonan", "Tengahan", "Wetanan"];

  const ROLE_INFO = {
    admin: { name: "Administrator", start: "Dashboard" },
    pengurus: { name: "Pengurus Jimpitan", start: "Dashboard" },
    petugas: { name: "Petugas Jimpitan", start: "Beranda" },
    warga: { name: "Warga", start: "Beranda" }
  };

  const MENUS = {
    admin: [
      ["Dashboard", "▦"],
      ["Permintaan Akun", "♙"],
      ["Data Warga", "♙"],
      ["Data Rumah", "⌂"],
      ["Akun Petugas", "♧"],
      ["QR Rumah", "▦"],
      ["Monitoring Kunjungan", "◷"],
      ["Rekap Jimpitan", "≡"],
      ["Riwayat Verifikasi", "✓"]
    ],
    pengurus: [
      ["Dashboard", "▦"],
      ["Verifikasi Setoran", "✓"],
      ["Riwayat Verifikasi", "◷"],
      ["Pemasukan", "＋"],
      ["Pengeluaran", "－"],
      ["Laporan Keuangan", "▤"],
      ["Monitoring Kunjungan", "⌂"]
    ],
    petugas: [
      ["Beranda", "⌂"],
      ["Scan QR", "▦"],
      ["Riwayat Kunjungan", "◷"],
      ["Setoran", "⇧"]
    ],
    warga: [
      ["Beranda", "⌂"],
      ["Monitoring", "◷"],
      ["Keuangan", "▤"]
    ]
  };

  const state = {
    user: null,
    page: "Dashboard",
    modal: null,
    db: Object.fromEntries(
      COLLECTIONS.map((key) => [key, loadCollection(key)])
    )
  };

  // =========================================================
  // DATABASE LOCAL STORAGE
  // =========================================================

  function loadCollection(key) {
    try {
      const value = JSON.parse(
        localStorage.getItem(STORAGE_PREFIX + key) || "[]"
      );

      if (!Array.isArray(value)) return [];

      // Menghapus properti NIK dari data warga lama.
      if (key === "residents") {
        return value.map(({ nik, NIK, ...resident }) => resident);
      }

      return value;
    } catch (error) {
      console.warn(`Data ${key} tidak dapat dibaca:`, error);
      return [];
    }
  }

  function saveCollection(key) {
    try {
      localStorage.setItem(
        STORAGE_PREFIX + key,
        JSON.stringify(state.db[key])
      );
      return true;
    } catch (error) {
      console.error(`Data ${key} gagal disimpan:`, error);
      alert("Data gagal disimpan. Periksa kapasitas penyimpanan browser.");
      return false;
    }
  }

  function saveAll() {
    COLLECTIONS.forEach(saveCollection);
  }



async function loadFirebaseData() {
  try {
    const currentUser = auth.currentUser;

    if (!currentUser) {
      throw new Error("Pengguna belum login.");
    }

    // Ambil profil pengguna yang sedang login.
    const profileSnap = await get(
      ref(database, `users/${currentUser.uid}`)
    );

    if (!profileSnap.exists()) {
      throw new Error("Profil pengguna tidak ditemukan.");
    }

    const profile = profileSnap.val();

    if (profile.active !== true) {
      throw new Error("Akun belum aktif.");
    }

    const role = profile.role;

    // Semua role aktif boleh membaca data rumah.
    const housesSnap = await get(ref(database, "houses"));

    state.db.houses = housesSnap.exists()
      ? Object.entries(housesSnap.val()).map(([id, data]) => ({
          ...data,
          id
        }))
      : [];

    // Default untuk role non-admin.
    state.db.residents = [];
    state.db.officers = [];

    // Hanya Admin yang membaca seluruh data warga dan akun.
    if (role === "admin") {
      const [residentsSnap, usersSnap] = await Promise.all([
        get(ref(database, "residents")),
        get(ref(database, "users"))
      ]);

      state.db.residents = residentsSnap.exists()
        ? Object.entries(residentsSnap.val()).map(([id, data]) => ({
            ...data,
            id
          }))
        : [];

      const users = usersSnap.exists() ? usersSnap.val() : {};

      state.db.officers = Object.entries(users)
        .filter(([uid, user]) =>
          user?.role === "petugas" && user?.active === true
        )
        .map(([uid, user]) => ({
          ...user,
          id: uid,
          uid
        }));
    }

    // Petugas hanya menggunakan profil akunnya sendiri.
    if (role === "petugas") {
      state.db.officers = [{
        ...profile,
        id: currentUser.uid,
        uid: currentUser.uid
      }];
    }

    saveCollection("houses");
    saveCollection("residents");
    saveCollection("officers");

  } catch (error) {
    console.error("Gagal mengambil data Firebase:", error);
    throw error;
  }
}


  // =========================================================
  // HELPER
  // =========================================================

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);
  }

  function todayKey() {
    const date = new Date();
    const local = new Date(
      date.getTime() - date.getTimezoneOffset() * 60000
    );
    return local.toISOString().slice(0, 10);
  }

  function formatDate(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);

    if (Number.isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(date);
  }

  function formatDateTime(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  }

  function rupiah(value) {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0
    }).format(Number(value) || 0);
  }

  function nextId(prefix, records) {
    const highest = records.reduce((max, item) => {
      const number =
        Number(String(item.id || "").replace(/\D/g, "")) || 0;

      return Math.max(max, number);
    }, 0);

    return prefix + String(highest + 1).padStart(3, "0");
  }

  function getHouse(houseId) {
    return state.db.houses.find(
      (house) => house.id === houseId
    );
  }

  function getResidentName(residentId) {
    return state.db.residents.find(
      (resident) => resident.id === residentId
    )?.name || "—";
  }

  function statusPill(text, type = "neutral") {
    return `<span class="status ${type}">${esc(text)}</span>`;
  }

  function stat(label, value, icon, foot = "") {
    return `
      <article class="stat-card">
        <div class="stat-top">
          <span>${esc(label)}</span>
          <span class="stat-icon">${icon}</span>
        </div>
        <div class="stat-value">${value}</div>
        <div class="stat-foot">${esc(foot)}</div>
      </article>
    `;
  }

  function shell(title, description, content) {
    return `
      <div class="welcome-row">
        <div>
          <h1>${esc(title)}</h1>
          <p>${esc(description)}</p>
        </div>
        <div class="date-pill">
          ◷ &nbsp; ${formatDate()}
        </div>
      </div>
      ${content}
    `;
  }

  function table(headers, rows, emptyText = "Belum ada data.") {
    const body = rows || `
      <tr>
        <td class="table-empty" colspan="${headers.length}">
          ${esc(emptyText)}
        </td>
      </tr>
    `;

    return `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              ${headers.map((header) => `<th>${esc(header)}</th>`).join("")}
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    `;
  }

  function emptyPanel(message) {
    return `
      <div class="panel">
        <div class="empty-state">${esc(message)}</div>
      </div>
    `;
  }

  function infoBanner(message) {
    return `<div class="info-banner">${message}</div>`;
  }

  // =========================================================
  // AKTIVITAS TERBARU
  // =========================================================

  function activityPanel() {
    const activities = [];

    state.db.visits
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 4)
      .forEach((visit) => {
        const house = getHouse(visit.houseId);

        activities.push(`
          <div class="activity">
            <span class="activity-dot"></span>
            <div>
              <strong>
                Kunjungan ${esc(house?.code || "rumah tidak ditemukan")}
              </strong>
              <small>${esc(formatDateTime(visit.createdAt))}</small>
            </div>
          </div>
        `);
      });

    state.db.deposits
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 3)
      .forEach((deposit) => {
        activities.push(`
          <div class="activity">
            <span class="activity-dot"></span>
            <div>
              <strong>Setoran ${esc(deposit.status || "tercatat")}</strong>
              <small>${esc(formatDateTime(deposit.createdAt))}</small>
            </div>
          </div>
        `);
      });

    return `
      <section class="panel">
        <h3>Aktivitas Terbaru</h3>
        <div class="panel-sub">
          Aktivitas yang tercatat pada browser ini
        </div>
        <div class="activity-list">
          ${activities.slice(0, 5).join("") ||
            `<div class="empty-state">Belum ada aktivitas tercatat.</div>`}
        </div>
      </section>
    `;
  }

  // =========================================================
  // LOGIN DAN SHELL APLIKASI
  // =========================================================

  function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value ?? "";
  }

  function showApp(user) {
    state.user = user;

    const login = $("loginPage");
    const app = $("app");

    if (login) login.classList.add("hidden");
    if (app) app.classList.remove("hidden");

    setText("sideName", user.name);
    setText("sideRoleName", ROLE_INFO[user.role]?.name || user.role);
    setText(
      "sideAvatar",
      (user.name || "U").charAt(0).toUpperCase()
    );
    setText("topUser", user.name);
    setText(
      "sidebarRole",
      (ROLE_INFO[user.role]?.name || user.role).toUpperCase()
    );

    setText(
      "todayLabel",
      new Intl.DateTimeFormat("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      }).format(new Date())
    );

   (async () => {
  try {
    await loadFirebaseData();
  } catch (error) {
    alert(
      "Gagal memuat data Firebase. Periksa koneksi dan Security Rules."
    );
  }

  renderPage(
    ROLE_INFO[user.role]?.start || "Dashboard"
  );
})();
  }

  function buildNav() {
    const nav = $("sideNav");
    if (!nav || !state.user) return;

    nav.innerHTML = (MENUS[state.user.role] || [])
      .map(([name, icon]) => `
        <button
          type="button"
          class="nav-item ${name === state.page ? "active" : ""}"
          data-page="${esc(name)}"
        >
          <span class="nav-icon">${icon}</span>
          ${esc(name)}
        </button>
      `)
      .join("");
  }

  
  // =========================================================
  // ADMIN: DASHBOARD
  // =========================================================

  function renderAdminDashboard() {
    const residents = state.db.residents.length;
    const houses = state.db.houses.length;

    const visitsToday = state.db.visits.filter(
      (visit) => visit.visitDate === todayKey()
    );

    const visitedIds = new Set(
      visitsToday.map((visit) => visit.houseId)
    );

    const visited = visitedIds.size;
    const notVisited = Math.max(0, houses - visited);

    const percent = houses
      ? Math.round((visited / houses) * 100)
      : 0;

    const rows = state.db.houses.slice(0, 6).map((house) => {
      const isVisited = visitedIds.has(house.id);

      return `
        <tr>
          <td><strong>${esc(house.code)}</strong></td>
          <td>${esc(house.address)}</td>
          <td>${esc(house.head || "—")}</td>
          <td>
            ${statusPill(
              isVisited ? "Sudah Dikunjungi" : "Belum Dikunjungi",
              isVisited ? "success" : "warning"
            )}
          </td>
        </tr>
      `;
    }).join("");

    return shell(
    `Selamat datang, ${state.user?.name || "admin"}!`,
      "Pantau pengelolaan jimpitan Nosari.",
      `

        <div class="stats-grid">
          ${stat("Total Warga", residents, "♙", "Warga terdaftar")}
          ${stat("Total Rumah", houses, "⌂", "Rumah terdaftar")}
          ${stat("Sudah Dikunjungi", visited, "✓", "Berdasarkan catatan kunjungan")}
          ${stat("Belum Dikunjungi", notVisited, "◷", "Rumah belum tercatat dikunjungi")}
        </div>

        <div class="two-col">
          <section class="panel">
            <h3>Progres Kunjungan Hari Ini</h3>
            <div class="panel-sub">
              Berdasarkan data kunjungan yang tercatat hari ini
            </div>
            <div class="stat-value">${percent}%</div>
            <div class="progress-line">
              <span style="width:${percent}%"></span>
            </div>
            <div class="progress-meta">
              <span>${visited} rumah dikunjungi</span>
              <span>${houses} total rumah</span>
            </div>
          </section>

          ${activityPanel()}
        </div>

        <div class="section-head">
          <h3>Data Rumah</h3>
          <button class="btn btn-secondary btn-small" data-page="Data Rumah">
            Lihat Semua →
          </button>
        </div>

        ${table(
          ["Kode Rumah", "Alamat", "Kepala Keluarga", "Status Hari Ini"],
          rows
        )}
      `
    );
  }

  // =========================================================
  // ADMIN: DATA WARGA
  // =========================================================

  function residentRows(items = state.db.residents) {
    return items.map((resident) => `
      <tr>
        <td>${esc(resident.id)}</td>
        <td><strong>${esc(resident.name)}</strong></td>
        <td>${esc(resident.phone || "—")}</td>
        <td>${esc(getHouse(resident.houseId)?.code || "Belum terhubung")}</td>
        <td>
          <div class="action-group">
            <button
              class="btn btn-secondary btn-small"
              data-edit="resident"
              data-id="${esc(resident.id)}"
            >Edit</button>

            <button
              class="btn btn-danger btn-small"
              data-delete="resident"
              data-id="${esc(resident.id)}"
            >Hapus</button>
          </div>
        </td>
      </tr>
    `).join("");
  }

  function renderResidents() {
    return shell(
      "Data Warga",
      "Kelola data warga dan hubungannya dengan rumah.",
      `
        <div class="toolbar">
          <input
            class="search-box"
            id="residentSearch"
            placeholder="Cari nama atau nomor telepon..."
          >
          <button class="btn btn-primary" data-modal="resident">
            ＋ Tambah Warga
          </button>
        </div>

        <div class="panel">
          <div class="section-head">
            <h3>Daftar Warga</h3>
            ${statusPill(`${state.db.residents.length} warga`)}
          </div>

          <div id="residentTable">
            ${table(
              ["ID Warga", "Nama Warga", "No. Telepon", "Rumah", "Aksi"],
              residentRows()
            )}
          </div>
        </div>
      `
    );
  }

  // =========================================================
  // ADMIN: DATA RUMAH
  // =========================================================

  
function houseRows(items = state.db.houses) {
  return items.map((house) => `
    <tr>
      <td><strong>${esc(house.code)}</strong></td>
      <td>${esc(house.address)}</td>
      <td>${esc(house.head || "Belum ditentukan")}</td>
      <td>${esc(house.wilayah || "Belum ditentukan")}</td>
      <td>${statusPill("Terdaftar", "success")}</td>
      <td>
        <div class="action-group">
          <button class="btn btn-secondary btn-small"
            data-edit="house" data-id="${esc(house.id)}">Edit</button>
          <button class="btn btn-danger btn-small"
            data-delete="house" data-id="${esc(house.id)}">Hapus</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function renderHouses() {
  const regionStats = WILAYAH.map((wilayah) => {
    const total = state.db.houses.filter(
      house => house.wilayah === wilayah
    ).length;

    return `
      <article class="stat-card">
        <div class="stat-top">
          <span>Rumah ${wilayah}</span>
          <span class="stat-icon">⌂</span>
        </div>
        <div class="stat-value">${total}</div>
        <div class="stat-foot">Rumah terdaftar</div>
      </article>
    `;
  }).join("");

  return shell(
    "Data Rumah",
    "Kelola rumah berdasarkan tiga wilayah tugas jimpitan.",
    `
      <div class="stats-grid">${regionStats}</div>

      <div class="toolbar">
        <input class="search-box" id="houseSearch"
          placeholder="Cari kode rumah, alamat, kepala keluarga, atau wilayah...">
        <button class="btn btn-primary" data-modal="house">
          ＋ Tambah Rumah
        </button>
      </div>

      <div class="panel">
        <div class="section-head">
          <h3>Daftar Rumah</h3>
          ${statusPill(`${state.db.houses.length} rumah`)}
        </div>
        <div id="houseTable">
          ${table(
            ["Kode Rumah", "Alamat", "Kepala Keluarga", "Wilayah", "Status", "Aksi"],
            houseRows()
          )}
        </div>
      </div>
    `
  );
}

  // =========================================================
  // ADMIN: AKUN PETUGAS
  // =========================================================

 
function officerRows(items = state.db.officers) {
  return items.map((officer) => `
    <tr>
      <td>${esc(officer.id)}</td>
      <td><strong>${esc(officer.name)}</strong></td>
      <td>${esc(officer.email || "—")}</td>
      <td>${esc(officer.phone || "—")}</td>
      <td>${esc(officer.wilayah || "—")}</td>
      <td>
        ${statusPill(
          officer.active ? "Aktif" : "Nonaktif",
          officer.active ? "success" : "neutral"
        )}
      </td>
      <td>
        <div class="action-group">
          <button class="btn btn-secondary btn-small"
            data-edit="officer" data-id="${esc(officer.id)}">Edit</button>
          <button class="btn btn-danger btn-small"
            data-delete="officer" data-id="${esc(officer.id)}">Hapus</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function renderOfficers() {
  const regionStats = WILAYAH.map((wilayah) => {
    const total = state.db.officers.filter(
      officer => officer.wilayah === wilayah
    ).length;

    return `
      <article class="stat-card">
        <div class="stat-top">
          <span>Petugas ${wilayah}</span>
          <span class="stat-icon">♙</span>
        </div>
        <div class="stat-value">${total}</div>
        <div class="stat-foot">Petugas terdaftar</div>
      </article>
    `;
  }).join("");

  return shell(
    "Akun Petugas",
    "Kelola petugas berdasarkan wilayah tugas masing-masing.",
    `
      <div class="stats-grid">${regionStats}</div>

      <div class="toolbar">
        <input class="search-box" id="officerSearch"
          placeholder="Cari nama, email, atau wilayah...">
        <button class="btn btn-primary" data-modal="officer">
          ＋ Tambah Petugas
        </button>
      </div>

      <div class="panel">
        <div class="section-head">
          <h3>Daftar Petugas</h3>
          ${statusPill(`${state.db.officers.length} petugas`)}
        </div>
        <div id="officerTable">
          ${table(
            ["ID", "Nama", "Email", "Telepon", "Wilayah", "Status", "Aksi"],
            officerRows()
          )}
        </div>
      </div>
    `
  );
}


  // =========================================================
  // ADMIN: QR RUMAH
  // =========================================================

  function renderQR() {
    const cards = state.db.houses.map((house) => `
      <article class="qr-card">
        <strong>${esc(house.code)}</strong>
        <small>${esc(house.address)}</small>
        <div class="qr-image" id="qr-${esc(house.id)}"></div>
        <small>ID Rumah: ${esc(house.id)}</small>
        <small>${esc(house.address)}</small>
        <small>Wilayah: ${esc(house.wilayah || "Belum ditentukan")}</small>
        <button
          class="btn btn-secondary btn-small"
          data-print-one="${esc(house.id)}"
        >Cetak QR</button>
      </article>
    `).join("");

    return shell(
      "QR Rumah",
      "Buat dan cetak QR unik yang ditempel pada setiap rumah.",
      `
        ${infoBanner(
          "QR Rumah menggunakan identitas rumah dan token dari Firebase Realtime Database. Pastikan setiap rumah sudah memiliki wilayah tugas."
        )}

        <div class="toolbar">
          ${statusPill(`${state.db.houses.length} QR rumah`)}
          <button
            class="btn btn-primary"
            data-print-all="true"
            ${state.db.houses.length ? "" : "disabled"}
          >Cetak Semua QR</button>
        </div>

        <div class="qr-grid" id="printArea">
          ${cards || `
            <div class="empty-state">
              Belum ada rumah. Tambahkan data rumah terlebih dahulu.
            </div>
          `}
        </div>
      `
    );
  }

  function drawQRCodes() {
  if (typeof window.QRCode !== "function") {
    console.error("Library QRCode belum dimuat.");
    return;
  }

  if (!state.db.houses || state.db.houses.length === 0) {
    console.warn("Data rumah belum tersedia.");
    return;
  }

  state.db.houses.forEach((house) => {
    const target = $("qr-" + house.id);
    if (!target) {
      console.warn("Elemen QR tidak ditemukan:", house.id);
      return;
    }

    const token = house.qrToken || house.token;

    if (!token) {
      console.warn("Token QR belum tersedia:", house.id);
      return;
    }

    // Siapkan URL dasar halaman RUKUN
    const baseUrl =
      window.location.origin +
      window.location.pathname;

    const qrUrl = new URL(baseUrl);

    qrUrl.searchParams.set("scan", house.id);
    qrUrl.searchParams.set("token", token);

    // Kosongkan QR lama
    target.innerHTML = "";

    try {
      new window.QRCode(target, {
        text: qrUrl.toString(),
        width: 132,
        height: 132,
        colorDark: "#0f172a",
        colorLight: "#ffffff",
        correctLevel: window.QRCode.CorrectLevel.M
      });
    } catch (error) {
      console.error(
        "Gagal membuat QR rumah:",
        house.id,
        error
      );
    }
  });
}

  // =========================================================
  // ADMIN: MONITORING KUNJUNGAN
  // =========================================================

  
function renderMonitoring() {
  const todayVisits = state.db.visits.filter(
    visit => visit.visitDate === todayKey()
  );

  const visitedIds = new Set(
    todayVisits.map(visit => visit.houseId)
  );

  const regionCards = WILAYAH.map((wilayah) => {
    const houses = state.db.houses.filter(
      house => house.wilayah === wilayah
    );

    const visited = houses.filter(
      house => visitedIds.has(house.id)
    ).length;

    const total = houses.length;
    const notVisited = total - visited;
    const percent = total
      ? Math.round((visited / total) * 100)
      : 0;

    return `
      <section class="panel">
        <h3>${wilayah}</h3>
        <div class="stat-value">${percent}%</div>

        <div class="progress-line">
          <span style="width:${percent}%"></span>
        </div>

        <div class="progress-meta">
          <span>${visited} sudah dikunjungi</span>
          <span>${total} rumah</span>
        </div>

        <div class="panel-sub">
          ${notVisited} rumah belum dikunjungi
        </div>
      </section>
    `;
  }).join("");

  const rows = state.db.houses.map((house) => {
    const visit = todayVisits.find(
      item => item.houseId === house.id
    );

    const officer = state.db.officers.find(
      item => item.id === visit?.officerId
    );

    const visited = visitedIds.has(house.id);

    return `
      <tr>
        <td><strong>${esc(house.code)}</strong></td>
        <td>${esc(house.address)}</td>
        <td>${esc(house.wilayah || "—")}</td>
        <td>${esc(officer?.name || "—")}</td>
        <td>${esc(visit ? formatDateTime(visit.createdAt) : "—")}</td>
        <td>
          ${statusPill(
            visited ? "Sudah Dikunjungi" : "Belum Dikunjungi",
            visited ? "success" : "warning"
          )}
        </td>
      </tr>
    `;
  }).join("");

  const totalHouses = state.db.houses.length;
  const totalVisited = state.db.houses.filter(
    house => visitedIds.has(house.id)
  ).length;

  return shell(
    "Monitoring Kunjungan",
    "Pantau progres kunjungan rumah berdasarkan tiga wilayah tugas.",
    `
      <div class="stats-grid">
        ${stat("Total Rumah", totalHouses, "⌂")}
        ${stat("Sudah Dikunjungi", totalVisited, "✓")}
        ${stat("Belum Dikunjungi",
          totalHouses - totalVisited, "◷")}
      </div>

      <div class="section-head">
        <h3>Progres Setiap Wilayah</h3>
        ${statusPill(formatDate())}
      </div>

      <div class="three-col">
        ${regionCards}
      </div>

      <div class="panel">
        <h3>Rincian Kunjungan Rumah</h3>
        ${table(
          ["Rumah", "Alamat", "Wilayah", "Petugas",
           "Waktu Kunjungan", "Status"],
          rows
        )}
      </div>
    `
  );
}


  // =========================================================
  // ADMIN: REKAP JIMPITAN
  // =========================================================

  function renderRekap() {
    const total = state.db.visits.reduce(
      (sum, visit) => sum + (Number(visit.amount) || 0),
      0
    );

    const count = state.db.visits.length;

    const rows = state.db.visits
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((visit) => `
        <tr>
          <td>${esc(formatDate(visit.visitDate))}</td>
          <td>${esc(getHouse(visit.houseId)?.code || "—")}</td>
          <td>${esc(visit.officerName || "—")}</td>
          <td>${esc(visit.note || "—")}</td>
          <td>${esc(rupiah(visit.amount))}</td>
        </tr>
      `).join("");

    return shell(
      "Rekap Jimpitan",
      "Ringkasan catatan jimpitan yang dimasukkan petugas.",
      `
        <div class="stats-grid">
          ${stat("Total Catatan", count, "≡")}
          ${stat("Total Jimpitan", rupiah(total), "＋")}
        </div>

        <div class="panel">
          <h3>Rincian Jimpitan</h3>
          ${table(
            ["Tanggal", "Rumah", "Petugas", "Keterangan", "Jumlah"],
            rows
          )}
        </div>
      `
    );
  }

  // =========================================================
  // ADMIN: RIWAYAT VERIFIKASI
  // =========================================================

  function renderVerificationHistory() {
  const isAdmin = state.user?.role === "admin";

  const rows = state.db.deposits
    .slice()
    .sort(
      (a, b) =>
        new Date(b.createdAt) - new Date(a.createdAt)
    )
    .map((deposit) => `
      <tr>
        <td>${esc(formatDateTime(deposit.createdAt))}</td>

        <td>${esc(deposit.officerName || "—")}</td>

        <td>${esc(rupiah(deposit.amount))}</td>

        <td>
          ${statusPill(
            deposit.officerConfirmed
              ? "Diserahkan"
              : "Belum dikonfirmasi",
            deposit.officerConfirmed
              ? "success"
              : "warning"
          )}
        </td>

        <td>
          ${statusPill(
            deposit.managerConfirmed
              ? "Diterima"
              : "Menunggu",
            deposit.managerConfirmed
              ? "success"
              : "warning"
          )}
        </td>

        ${
          isAdmin
            ? `
              <td>
                <button
                  type="button"
                  class="btn btn-danger btn-small"
                  data-delete-deposit="${esc(deposit.id)}"
                >
                  Hapus
                </button>
              </td>
            `
            : ""
        }
      </tr>
    `)
    .join("");

  const headers = [
    "Waktu",
    "Petugas",
    "Jumlah",
    "Konfirmasi Petugas",
    "Konfirmasi Pengurus"
  ];

  if (isAdmin) {
    headers.push("Aksi");
  }

  return shell(
    "Riwayat Verifikasi",
    "Pantau konfirmasi penyerahan petugas dan penerimaan pengurus.",
    `
      <div class="panel">
        <h3>Riwayat Setoran</h3>

        ${table(headers, rows)}
      </div>
    `
  );
}

async function deleteDepositHistory(depositId) {
  // Hanya Admin yang boleh menghapus riwayat.
  if (state.user?.role !== "admin") {
    alert("Akses ditolak. Hanya Admin yang dapat menghapus riwayat setoran.");
    return;
  }

  const deposit = state.db.deposits.find(
    (item) => item.id === depositId
  );

  if (!deposit) {
    alert("Riwayat setoran tidak ditemukan.");
    return;
  }

    const confirmed = await showRukunConfirm(
    "Hapus riwayat setoran",
    `Hapus riwayat setoran ${deposit.id} sebesar ${rupiah(deposit.amount)}? Data yang dihapus tidak dapat dikembalikan.`,
    "Ya, Hapus"
  );

  if (!confirmed) return;

  state.db.deposits = state.db.deposits.filter(
    (item) => item.id !== depositId
  );

  saveCollection("deposits");

  renderPage(state.page);

  alert("Riwayat setoran berhasil dihapus.");
}

  // ------------------------- ADMIN: PERMINTAAN AKUN -------------------------

function renderAccountRequests() {
  const html = shell(
    "Permintaan Akun Warga",
    "Periksa pendaftaran warga, hubungkan dengan rumah, lalu berikan persetujuan.",
    `
      <div class="panel">
        <div class="section-head">
          <h3>Daftar Pendaftar Menunggu Persetujuan</h3>
          <span class="status warning" id="pendingAccountCount">Memuat...</span>
        </div>

        <div id="accountRequestList">
          <div class="empty-state">Memuat permintaan akun...</div>
        </div>
      </div>
    `
  );

  return html;
}

async function loadAccountRequests() {
  const target = $("accountRequestList");
  const count = $("pendingAccountCount");

  if (!target) return;

  target.innerHTML = `<div class="empty-state">Mengambil data pendaftar...</div>`;

  try {
    const snapshot = await get(ref(database, "users"));
    const users = snapshot.exists() ? snapshot.val() : {};

    const pendingUsers = Object.entries(users)
      .filter(([uid, user]) =>
        user &&
        user.role === "warga" &&
        user.status === "pending" &&
        user.active === false
      );

    if (count) {
      count.textContent = `${pendingUsers.length} Permintaan`;
    }

    if (!pendingUsers.length) {
      target.innerHTML = `
        <div class="empty-state">
          Belum ada pendaftaran warga yang menunggu persetujuan.
        </div>
      `;
      return;
    }

    const houseOptions = state.db.houses.map(house => `
      <option value="${esc(house.id)}">
        ${esc(house.code)} — ${esc(house.address)}
      </option>
    `).join("");

    const rows = pendingUsers.map(([uid, user]) => `
      <tr>
        <td>
          <strong>${esc(user.name || "Tanpa nama")}</strong>
          <div class="panel-sub">${esc(user.email || "")}</div>
        </td>

        <td>
          <select
            class="field-control"
            data-house-for="${esc(uid)}"
          >
            <option value="">Pilih rumah</option>
            ${houseOptions}
          </select>
        </td>

        <td>
          <div class="action-group">
            <button
              class="btn btn-primary btn-small"
              data-approve-user="${esc(uid)}"
            >
              Setujui
            </button>

            <button
              class="btn btn-danger btn-small"
              data-reject-user="${esc(uid)}"
            >
              Tolak
            </button>
          </div>
        </td>
      </tr>
    `).join("");

    target.innerHTML = table(
      ["Nama dan Email", "Hubungkan Rumah", "Tindakan"],
      rows
    );

  } catch (error) {
    console.error("Gagal mengambil permintaan akun:", error);

    target.innerHTML = `
      <div class="empty-state">
        Gagal mengambil permintaan akun. Periksa koneksi dan Firebase Security Rules.
      </div>
    `;
  }
}

async function approveAccount(uid) {
  if (state.user?.role !== "admin") {
    alert("Hanya Admin yang dapat menyetujui akun.");
    return;
  }

  const houseSelect = [...document.querySelectorAll("[data-house-for]")]
    .find(element => element.dataset.houseFor === uid);

  const houseId = houseSelect?.value;

  if (!houseId) {
    alert("Pilih rumah terlebih dahulu.");
    return;
  }

  const house = state.db.houses.find(item => item.id === houseId);

  if (!house) {
    alert("Data rumah tidak ditemukan.");
    return;
  }

    const confirmed = await showRukunConfirm(
    "Setujui akun warga",
    `Akun warga akan disetujui dan dihubungkan dengan ${house.code}.`,
    "Ya, Setujui"
  );

  if (!confirmed) return;

  try {
    await update(ref(database, `users/${uid}`), {
      houseId,
      status: "approved",
      active: true,
      approvedAt: new Date().toISOString(),
      approvedBy: state.user.uid
    });

    alert("Akun warga berhasil disetujui.");

    await loadAccountRequests();

  } catch (error) {
    console.error("Persetujuan akun gagal:", error);
    alert("Gagal menyetujui akun. Periksa hak akses Firebase.");
  }
}

async function rejectAccount(uid) {
  if (state.user?.role !== "admin") {
    alert("Hanya Admin yang dapat menolak akun.");
    return;
  }

  const confirmed = await showRukunConfirm(
    "Tolak akun warga",
    "Yakin ingin menolak pendaftaran warga ini?",
    "Ya, Tolak"
  );

  if (!confirmed) return;

  try {
    await update(ref(database, `users/${uid}`), {
      status: "rejected",
      active: false,
      rejectedAt: new Date().toISOString(),
      rejectedBy: state.user.uid
    });

    alert("Pendaftaran warga telah ditolak.");

    await loadAccountRequests();

  } catch (error) {
    console.error("Penolakan akun gagal:", error);
    alert("Gagal menolak akun. Periksa hak akses Firebase.");
  }
}

  function renderAdmin(page) {
    switch (page) {
      case "Permintaan Akun":
      return renderAccountRequests();
      case "Data Warga":
        return renderResidents();

      case "Data Rumah":
        return renderHouses();

      case "Akun Petugas":
        return renderOfficers();

      case "QR Rumah":
        return renderQR();

      case "Monitoring Kunjungan":
        return renderMonitoring();

      case "Rekap Jimpitan":
        return renderRekap();

      case "Riwayat Verifikasi":
        return renderVerificationHistory();

      default:
        return renderAdminDashboard();
    }
  }

  // =========================================================
  // ROLE PENGURUS JIMPITAN
  // =========================================================

  function renderPengurus(page) {
    if (page === "Verifikasi Setoran") {
      const pending = state.db.deposits.filter(
        (deposit) => !deposit.managerConfirmed
      );

      const rows = pending.map((deposit) => `
        <tr>
          <td>${esc(formatDateTime(deposit.createdAt))}</td>
          <td>${esc(deposit.officerName || "—")}</td>
          <td>${esc(rupiah(deposit.amount))}</td>
          <td>
            <button
              class="btn btn-primary btn-small"
              data-confirm-deposit="${esc(deposit.id)}"
            >Konfirmasi Terima</button>
          </td>
        </tr>
      `).join("");

      return shell(
        page,
        "Periksa uang yang diserahkan petugas.",
        `
          <div class="panel">
            <h3>Setoran Menunggu Verifikasi</h3>
            ${table(["Waktu", "Petugas", "Jumlah", "Aksi"], rows)}
          </div>
        `
      );
    }

    if (page === "Riwayat Verifikasi") {
      return renderVerificationHistory();
    }

    if (page === "Monitoring Kunjungan") {
      return renderMonitoring();
    }

    if (page === "Pemasukan") {
      return renderIncome();
    }

    if (page === "Pengeluaran") {
      return renderExpenses();
    }

    if (page === "Laporan Keuangan") {
      return renderFinanceReport();
    }

    const income = state.db.deposits
      .filter((item) => item.managerConfirmed)
      .reduce((sum, item) => sum + Number(item.amount || 0), 0);

    const expense = state.db.expenses.reduce(
      (sum, item) => sum + Number(item.amount || 0),
      0
    );

    const pending = state.db.deposits.filter(
      (item) => !item.managerConfirmed
    ).length;

    return shell(
    `Selamat datang, ${state.user?.name || "pengurus"}!`,
      "Kelola setoran dan pantau transparansi keuangan kampung.",
      `
        <div class="stats-grid">
          ${stat("Pemasukan Terverifikasi", rupiah(income), "↗")}
          ${stat("Total Pengeluaran", rupiah(expense), "↘")}
          ${stat("Saldo Kas", rupiah(income - expense), "◈")}
          ${stat("Menunggu Verifikasi", pending, "◷")}
        </div>
        ${activityPanel()}
      `
    );
  }

  function renderIncome() {
    const rows = state.db.deposits
      .filter((item) => item.managerConfirmed)
      .map((item) => `
        <tr>
          <td>${esc(formatDateTime(item.createdAt))}</td>
          <td>${esc(item.officerName || "—")}</td>
          <td>${esc(rupiah(item.amount))}</td>
          <td>${esc(item.note || "—")}</td>
        </tr>
      `).join("");

    return shell(
      "Pemasukan",
      "Daftar uang jimpitan yang sudah diterima dan diverifikasi.",
      `
        <div class="panel">
          ${table(["Waktu", "Petugas", "Jumlah", "Keterangan"], rows)}
        </div>
      `
    );
  }

  function renderExpenses() {
    const rows = state.db.expenses.map((item) => `
      <tr>
        <td>${esc(formatDateTime(item.createdAt))}</td>
        <td>${esc(item.description)}</td>
        <td>${esc(rupiah(item.amount))}</td>
      </tr>
    `).join("");

    return shell(
      "Pengeluaran",
      "Catat dan pantau penggunaan kas kampung.",
      `
        <div class="toolbar">
          <button class="btn btn-primary" data-modal="expense">
            ＋ Tambah Pengeluaran
          </button>
        </div>

        <div class="panel">
          ${table(["Waktu", "Keterangan", "Jumlah"], rows)}
        </div>
      `
    );
  }

  function renderFinanceReport() {
    const income = state.db.deposits
      .filter((item) => item.managerConfirmed)
      .reduce((sum, item) => sum + Number(item.amount || 0), 0);

    const expense = state.db.expenses.reduce(
      (sum, item) => sum + Number(item.amount || 0),
      0
    );

    return shell(
      "Laporan Keuangan",
      "Ringkasan pemasukan, pengeluaran, dan saldo kas.",
      `
        <div class="stats-grid">
          ${stat("Pemasukan", rupiah(income), "↗")}
          ${stat("Pengeluaran", rupiah(expense), "↘")}
          ${stat("Saldo", rupiah(income - expense), "◈")}
        </div>
      `
    );
  }

  // =========================================================
  // ROLE PETUGAS JIMPITAN
  // =========================================================

  function renderPetugas(page) {
    if (page === "Scan QR") {
      return shell(
        "Scan QR Rumah",
        "Pindai QR rumah sesuai wilayah tugas kamu.",
        `
          <div class="stats-grid">
            ${stat("Wilayah Tugas", esc(state.user.wilayah || "Belum diatur"), "⌂")}
            ${stat("Tanggal", formatDate(), "◷")}
          </div>

          <section class="panel">
            <div class="section-head">
              <h3>Pemindai QR Rumah</h3>
              ${statusPill(state.user.wilayah || "Wilayah belum diatur", "info")}
            </div>

            <p class="panel-sub">
              Arahkan kamera ke QR yang terpasang pada rumah.
              Pastikan rumah berada di wilayah tugas kamu.
            </p>

            <div id="qr-reader" style="width:100%;max-width:520px;margin:20px auto"></div>

            <div id="scanMessage" class="info-banner">
              Tekan tombol Mulai Scan untuk mengaktifkan kamera.
            </div>

            <div class="toolbar">
              <button class="btn btn-primary" id="startScan">
                Mulai Scan
              </button>
              <button class="btn btn-secondary" id="stopScan" disabled>
                Hentikan Kamera
              </button>
            </div>
          </section>
        `
      );
    }

    if (page === "Riwayat Kunjungan") {
      const rows = state.db.visits.map((visit) => `
        <tr>
          <td>${esc(formatDate(visit.visitDate))}</td>
          <td>${esc(getHouse(visit.houseId)?.code || "—")}</td>
          <td>${esc(rupiah(visit.amount))}</td>
          <td>${esc(visit.note || "—")}</td>
        </tr>
      `).join("");

      return shell(
        page,
        "Daftar kunjungan yang tercatat.",
        `
          <div class="panel">
            ${table(
              ["Tanggal", "Rumah", "Jumlah", "Keterangan"],
              rows
            )}
          </div>
        `
      );
    }

    if (page === "Setoran") {
      const rows = state.db.deposits.map((deposit) => `
        <tr>
          <td>${esc(formatDateTime(deposit.createdAt))}</td>
          <td>${esc(rupiah(deposit.amount))}</td>
          <td>
            ${statusPill(
              deposit.officerConfirmed ? "Sudah diserahkan" : "Belum diserahkan",
              deposit.officerConfirmed ? "success" : "warning"
            )}
          </td>
          <td>
            ${statusPill(
              deposit.managerConfirmed ? "Diterima pengurus" : "Menunggu pengurus",
              deposit.managerConfirmed ? "success" : "warning"
            )}
          </td>
        </tr>
      `).join("");

      return shell(
        "Setoran",
        "Catat penyerahan uang kepada Pengurus Jimpitan.",
        `
          <div class="toolbar">
            <button class="btn btn-primary" data-modal="deposit">
              ＋ Catat Penyerahan Uang
            </button>
          </div>

          <div class="panel">
            ${table(
              ["Waktu", "Jumlah", "Status Petugas", "Status Pengurus"],
              rows
            )}
          </div>
        `
      );
    }

    const ownVisits = state.db.visits.filter(
      (visit) => visit.officerId === state.user.id
    );

    return shell(
    `Selamat datang, ${state.user?.name || "petugas"}!`,
    "Bertugas dengan sepenuh hati",
    
      `
        <div class="stats-grid">
          ${stat("Total Kunjungan", ownVisits.length, "⌂")}
          ${stat(
            "Kunjungan Hari Ini",
            ownVisits.filter((visit) => visit.visitDate === todayKey()).length,
            "✓"
          )}
        </div>

        <div class="toolbar">
          <button class="btn btn-primary" data-page="Scan QR">
            Buka Scan QR
          </button>
          <button class="btn btn-secondary" data-page="Setoran">
            Kelola Setoran
          </button>
        </div>
      `
    );
  }

  // =========================================================
  // ROLE WARGA
  // =========================================================

  function renderWarga(page) {
    if (page === "Monitoring") {
      const todayVisits = state.db.visits.filter(
        (visit) => visit.visitDate === todayKey()
      );

      const rows = state.db.houses.map((house) => {
        const visited = todayVisits.some(
          (visit) => visit.houseId === house.id
        );

        return `
          <tr>
            <td>${esc(house.code)}</td>
            <td>${esc(house.address)}</td>
            <td>
              ${statusPill(
                visited ? "Sudah Dikunjungi" : "Belum Dikunjungi",
                visited ? "success" : "warning"
              )}
            </td>
          </tr>
        `;
      }).join("");

      return shell(
        "Monitoring Kunjungan",
        "Lihat status kunjungan rumah hari ini.",
        `
          <div class="panel">
            ${table(
              ["Kode Rumah", "Alamat", "Status Hari Ini"],
              rows
            )}
          </div>
        `
      );
    }

    if (page === "Keuangan") {
      const income = state.db.deposits
        .filter((item) => item.managerConfirmed)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0);

      const expense = state.db.expenses.reduce(
        (sum, item) => sum + Number(item.amount || 0),
        0
      );

      return shell(
        "Informasi Keuangan",
        "Ringkasan keuangan kampung yang dapat dilihat warga.",
        `
          <div class="stats-grid">
            ${stat("Total Pemasukan", rupiah(income), "↗")}
            ${stat("Total Pengeluaran", rupiah(expense), "↘")}
            ${stat("Saldo Kas", rupiah(income - expense), "◈")}
          </div>
        `
      );
    }

    return shell(
      `Halo, ${state.user?.name || "warga"}!`,
      "Informasi kunjungan dan ringkasan kas kampung.",
      `
        <div class="stats-grid">
          ${stat("Jumlah Rumah", state.db.houses.length, "⌂")}
          ${stat(
            "Kunjungan Hari Ini",
            new Set(
              state.db.visits
                .filter((visit) => visit.visitDate === todayKey())
                .map((visit) => visit.houseId)
            ).size,
            "✓"
          )}
        </div>

        <div class="toolbar">
          <button class="btn btn-primary" data-page="Monitoring">
            Lihat Monitoring
          </button>
          <button class="btn btn-secondary" data-page="Keuangan">
            Lihat Keuangan
          </button>
        </div>
      `
    );
  }


let qrScanner = null;
let scanProcessing = false;

function setScanMessage(message, type = "info") {
  const target = $("scanMessage");
  if (!target) return;

  target.textContent = message;
  target.className = `info-banner ${type}`;
}

async function startQrScanner() {
  if (state.user?.role !== "petugas") {
    alert("Fitur scan QR hanya untuk Petugas.");
    return;
  }

  if (!state.user.wilayah || !WILAYAH.includes(state.user.wilayah)) {
    setScanMessage(
      "Wilayah tugas akun belum diatur Admin. Scan tidak dapat dilakukan.",
      "error"
    );
    return;
  }

  if (typeof window.Html5Qrcode !== "function") {
    setScanMessage(
      "Library pemindai QR belum dimuat. Periksa koneksi internet.",
      "error"
    );
    return;
  }

  try {
    if (qrScanner) {
      try {
        await qrScanner.stop();
        await qrScanner.clear();
      } catch (_) {}
    }

    qrScanner = new window.Html5Qrcode("qr-reader");
    scanProcessing = false;

    await qrScanner.start(
      { facingMode: "environment" },
      {
        fps: 10,
        qrbox: { width: 250, height: 250 }
      },
      async (decodedText) => {
        if (scanProcessing) return;

        scanProcessing = true;

        try {
          await processScannedQr(decodedText);
        } finally {
          scanProcessing = false;
        }
      },
      () => {}
    );

    $("startScan").disabled = true;
    $("stopScan").disabled = false;

    setScanMessage("Kamera aktif. Arahkan ke QR rumah.");
  } catch (error) {
    console.error("Kamera QR gagal:", error);

    setScanMessage(
      "Kamera tidak dapat diaktifkan. Izinkan akses kamera pada browser.",
      "error"
    );
  }
}

async function stopQrScanner() {
  if (!qrScanner) return;

  try {
    if (qrScanner.isScanning) {
      await qrScanner.stop();
    }

    await qrScanner.clear();
  } catch (error) {
    console.warn("Pemindai QR:", error);
  }

  qrScanner = null;

  if ($("startScan")) $("startScan").disabled = false;
  if ($("stopScan")) $("stopScan").disabled = true;

  setScanMessage("Pemindaian dihentikan.");
}

async function processScannedQr(decodedText) {
  let qrData;

  try {
    qrData = JSON.parse(decodedText);
  } catch (_) {
    setScanMessage("QR tidak valid atau bukan QR rumah RUKUN.", "error");
    return;
  }

  if (
    qrData.app !== "RUKUN" ||
    !qrData.houseId ||
    !qrData.token
  ) {
    setScanMessage("QR bukan identitas rumah RUKUN.", "error");
    return;
  }

  const houseId = String(qrData.houseId);
  const today = todayKey();

  try {
    // Ambil data rumah langsung dari Firebase.
    const houseSnapshot = await get(
      ref(database, `houses/${houseId}`)
    );

    if (!houseSnapshot.exists()) {
      setScanMessage(
        "Data rumah belum tersedia di Firebase. Admin perlu menyinkronkan QR Rumah.",
        "error"
      );
      return;
    }

    const house = {
      id: houseId,
      ...houseSnapshot.val()
    };

    if (house.active === false) {
      setScanMessage("Rumah ini sedang dinonaktifkan.", "error");
      return;
    }

    // Validasi token QR terhadap token Firebase.
    if (String(house.qrToken || house.token || "") !== String(qrData.token)) {
      setScanMessage(
        "Token QR tidak cocok. QR mungkin sudah tidak berlaku.",
        "error"
      );
      return;
    }

    // Validasi wilayah petugas.
    if (house.wilayah !== state.user.wilayah) {
      setScanMessage(
        `Ditolak! Rumah ini berada di wilayah ${house.wilayah || "belum ditentukan"}, sedangkan tugas kamu ${state.user.wilayah}.`,
        "error"
      );
      return;
    }

    const visitRef = ref(
      database,
      `visits/${today}/${houseId}`
    );

    const existingVisit = await get(visitRef);

    if (existingVisit.exists()) {
      setScanMessage(
        `Rumah ${house.code || houseId} sudah dikunjungi hari ini.`,
        "warning"
      );
      return;
    }

    const visitRecord = {
      houseId,
      houseCode: house.code || houseId,
      wilayah: house.wilayah,
      officerId: state.user.uid,
      officerName: state.user.name,
      visitDate: today,
      createdAt: new Date().toISOString(),
      status: "visited"
    };

    await set(visitRef, visitRecord);

    // Perbarui data lokal agar halaman langsung ikut berubah.
    state.db.visits = state.db.visits.filter(
      visit => !(visit.visitDate === today && visit.houseId === houseId)
    );

    state.db.visits.push({
      id: `${today}_${houseId}`,
      ...visitRecord
    });

    saveCollection("visits");

    setScanMessage(
      `Berhasil! Rumah ${house.code || houseId} di wilayah ${house.wilayah} tercatat dikunjungi.`,
      "success"
    );

    await stopQrScanner();

  } catch (error) {
    console.error("Pencatatan kunjungan gagal:", error);

    setScanMessage(
      "Gagal mencatat kunjungan ke Firebase. Periksa koneksi atau izin database.",
      "error"
    );
  }
}


async function syncHousesToFirebase() {
  if (state.user?.role !== "admin") return;

  const housesRef = ref(database, "houses");
  const snapshot = await get(housesRef);
  const remote = snapshot.exists() ? snapshot.val() : {};

  const merged = new Map();

  // Data yang sudah ada di Firebase.
  Object.entries(remote).forEach(([id, data]) => {
    merged.set(id, { id, ...data });
  });

  // Data lokal Admin: rumah baru atau perubahan terbaru.
  state.db.houses.forEach((house) => {
    merged.set(house.id, {
      ...merged.get(house.id),
      ...house,
      id: house.id
    });
  });

  const validHouses = [...merged.values()].filter(
    house => WILAYAH.includes(house.wilayah)
  );

  for (const house of validHouses) {
    const token =
      house.qrToken ||
      house.token ||
      `rukun-house-${house.id}`;

    const firebaseHouse = {
      id: house.id,
      code: house.code || house.id,
      address: house.address || "",
      head: house.head || "",
      wilayah: house.wilayah,
      qrToken: token,
      token,
      active: house.active !== false,
      updatedAt: new Date().toISOString()
    };

    await update(
      ref(database, `houses/${house.id}`),
      firebaseHouse
    );

    house.qrToken = token;
    house.token = token;
  }

  state.db.houses = [...merged.values()];
  saveCollection("houses");

  return {
    total: state.db.houses.length,
    missingRegion: state.db.houses.filter(
      house => !WILAYAH.includes(house.wilayah)
    ).length
  };
}


  // =========================================================
  // RENDER HALAMAN
  // =========================================================

  function renderPage(page) {
    if (!state.user) return;

    const allowed = (MENUS[state.user.role] || []).map(
      ([name]) => name
    );

    if (!allowed.includes(page)) {
      page = ROLE_INFO[state.user.role]?.start || allowed[0];
    }

    state.page = page;

    setText("pageTitle", page);
    buildNav();

    let html;

    if (state.user.role === "admin") {
      html = renderAdmin(page);
    } else if (state.user.role === "pengurus") {
      html = renderPengurus(page);
    } else if (state.user.role === "petugas") {
      html = renderPetugas(page);
    } else {
      html = renderWarga(page);
    }

    const content = $("pageContent");

    if (content) {
      content.innerHTML = html;
    }
  
    if (page === "QR Rumah") {
      drawQRCodes();

      if (state.user.role === "admin") {
        syncHousesToFirebase()
          .then((result) => {
            if (state.page !== "QR Rumah") return;

            const content = $("pageContent");

            if (content) {
              content.innerHTML = renderAdmin("QR Rumah");
            }

            drawQRCodes();

            if (result?.missingRegion) {
              console.warn(
                `${result.missingRegion} rumah belum memiliki wilayah tugas.`
              );
            }
          })
          .catch((error) => {
            console.error("Sinkronisasi QR gagal:", error);

            const message = document.querySelector(
              "#pageContent .info-banner"
            );

            if (message) {
              message.textContent =
                "Gagal menyinkronkan rumah ke Firebase. Periksa koneksi dan Firebase Security Rules.";
            }
          });
      }
    }

    if (page === "Permintaan Akun") {
      loadAccountRequests();
    }
  }

  // =========================================================
  // MODAL FORM
  // =========================================================

  function openModal(type, id = null) {
    const collection = ({
      resident: "residents",
      house: "houses",
      officer: "officers",
      expense: "expenses",
      deposit: "deposits"
    })[type];

    if (!collection) return;

    const item = id
      ? state.db[collection].find((record) => record.id === id)
      : null;

    if (id && !item) return;

    const edit = Boolean(item);

    let title = "";
    let fields = "";

    // FORM WARGA
    if (type === "resident") {
      title = edit ? "Edit Data Warga" : "Tambah Warga";

      fields = `
        <div class="form-field">
          <label>Nama lengkap</label>
          <input
            class="field-control"
            name="name"
            maxlength="100"
            required
            value="${esc(item?.name || "")}"
          >
        </div>

        <div class="form-field">
          <label>Nomor telepon</label>
          <input
            class="field-control"
            name="phone"
            inputmode="tel"
            maxlength="20"
            value="${esc(item?.phone || "")}"
          >
        </div>

        <div class="form-field">
          <label>Rumah</label>
          <select class="field-control" name="houseId">
            <option value="">Belum ditentukan</option>

            ${state.db.houses.map((house) => `
              <option
                value="${esc(house.id)}"
                ${item?.houseId === house.id ? "selected" : ""}
              >
                ${esc(house.code)} — ${esc(house.address)}
              </option>
            `).join("")}
          </select>
        </div>
      `;
    }

    // FORM RUMAH
    
      else if (type === "house") {
      title = edit ? "Edit Data Rumah" : "Tambah Rumah";

      fields = `
        <div class="form-field">
          <label>Kode rumah</label>
          <input class="field-control" name="code"
            maxlength="30" required
            value="${esc(item?.code || "")}"
            placeholder="Contoh: RUMAH-001">
        </div>

        <div class="form-field">
          <label>Alamat rumah</label>
          <input class="field-control" name="address"
            maxlength="200" required
            value="${esc(item?.address || "")}">
        </div>

        <div class="form-field">
          <label>Kepala keluarga</label>
          <select class="field-control" name="head">
            <option value="">Belum ditentukan</option>
            ${state.db.residents.map((resident) => `
              <option value="${esc(resident.name)}"
                ${item?.head === resident.name ? "selected" : ""}>
                ${esc(resident.name)}
              </option>
            `).join("")}
          </select>
        </div>

        <div class="form-field">
          <label>Wilayah tugas</label>
          <select class="field-control" name="wilayah" required>
            <option value="">Pilih wilayah</option>
            ${WILAYAH.map((wilayah) => `
              <option value="${wilayah}"
                ${item?.wilayah === wilayah ? "selected" : ""}>
                ${wilayah}
              </option>
            `).join("")}
          </select>
        </div>
      `;
    }

    // FORM PETUGAS
  
    else if (type === "officer") {
      title = edit ? "Edit Data Petugas" : "Tambah Petugas";

      fields = `
        <div class="form-field">
          <label>Nama petugas</label>
          <input class="field-control" name="name"
            maxlength="100" required
            value="${esc(item?.name || "")}">
        </div>

        <div class="form-field">
          <label>Email</label>
          <input class="field-control" type="email" name="email"
            required value="${esc(item?.email || "")}">
        </div>

        ${edit ? "" : `
          <div class="form-field">
            <label>Password awal akun</label>
            <input
              class="field-control"
              type="password"
              name="password"
              minlength="8"
              autocomplete="new-password"
              required
              placeholder="Minimal 8 karakter"
            >
          </div>
        `}

        <div class="form-field">
          <label>Nomor telepon</label>
          <input class="field-control" name="phone"
            maxlength="20"
            value="${esc(item?.phone || "")}">
        </div>

        <div class="form-field">
          <label>Wilayah tugas</label>
          <select class="field-control" name="wilayah" required>
            <option value="">Pilih wilayah tugas</option>
            ${WILAYAH.map((wilayah) => `
              <option value="${wilayah}"
                ${item?.wilayah === wilayah ? "selected" : ""}>
                ${wilayah}
              </option>
            `).join("")}
          </select>
        </div>

        <div class="form-field">
          <label>Status akun</label>
          <select class="field-control" name="active">
            <option value="true"
              ${item?.active !== false ? "selected" : ""}>Aktif</option>
            <option value="false"
              ${item?.active === false ? "selected" : ""}>Nonaktif</option>
          </select>
        </div>
      `;
      }

      // FORM SETORAN
      else if (type === "deposit") {
        title = "Catat Penyerahan Uang";

        fields = `
          <div class="form-field">
            <label>Jumlah uang (Rp)</label>
            <input
              class="field-control"
              type="number"
              name="amount"
              min="0"
              step="1"
              required
            >
          </div>

          <div class="form-field">
            <label>Keterangan</label>
            <input
              class="field-control"
              name="note"
              maxlength="200"
              placeholder="Keterangan tambahan"
            >
          </div>

          <div class="form-field">
            <label>Konfirmasi petugas</label>
            <select class="field-control" name="officerConfirmed">
              <option value="true">Saya sudah menyerahkan uang</option>
            </select>
          </div>
        `;
      }

    // FORM PENGELUARAN
    else {
      title = "Tambah Pengeluaran";

      fields = `
        <div class="form-field">
          <label>Keterangan pengeluaran</label>
          <input
            class="field-control"
            name="description"
            maxlength="200"
            required
          >
        </div>

        <div class="form-field">
          <label>Jumlah (Rp)</label>
          <input
            class="field-control"
            type="number"
            name="amount"
            min="1"
            step="1"
            required
          >
        </div>
      `;
    }

    state.modal = { type, id };

    closeModal(false);

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.id = "rukunModal";

    backdrop.innerHTML = `
      <section
        class="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalTitle"
      >
        <div class="modal-head">
          <h3 id="modalTitle">${esc(title)}</h3>
          <button
            type="button"
            class="modal-close"
            data-close-modal
            aria-label="Tutup"
          >×</button>
        </div>

        <form id="dataForm">
          <div class="form-grid">${fields}</div>

          <div class="modal-actions">
            <button
              type="button"
              class="btn btn-secondary"
              data-close-modal
            >Batal</button>

            <button
              class="btn btn-primary"
              type="submit"
            >Simpan</button>
          </div>
        </form>
      </section>
    `;

    document.body.appendChild(backdrop);
    backdrop.querySelector("input")?.focus();
  }

  function closeModal(clearState = true) {
    $("rukunModal")?.remove();

    if (clearState) {
      state.modal = null;
    }
  }

  // =========================================================
  // SIMPAN DATA FORM
  // =========================================================

  async function saveModal(form) {
    if (!state.modal) return;

    const { type, id } = state.modal;

    const values = Object.fromEntries(
      new FormData(form).entries()
    );

    const collection = ({
      resident: "residents",
      house: "houses",
      officer: "officers",
      expense: "expenses",
      deposit: "deposits"
    })[type];

    if (!collection) return;

    // VALIDASI WARGA
    if (type === "resident") {
      values.name = values.name.trim();
      values.phone = values.phone.trim();
      values.houseId = values.houseId || "";

      if (!values.name) {
        return alert("Nama warga wajib diisi.");
      }
    }

    // VALIDASI RUMAH
    if (type === "house") {
      values.code = values.code.trim();
      values.address = values.address.trim();
      values.head = values.head || "Belum ditentukan";

      if (!values.code || !values.address) {
        return alert("Kode dan alamat rumah wajib diisi.");
      }

      if (!WILAYAH.includes(values.wilayah)) {
        return alert("Pilih wilayah rumah yang valid.");
      }

      if (state.db.houses.some(
        house => house.code.toLowerCase() === values.code.toLowerCase()
          && house.id !== id
      )) {
        return alert("Kode rumah sudah digunakan.");
      }
    }

    if (type === "officer") {
      values.name = values.name.trim();
      values.email = values.email.trim().toLowerCase();
      values.phone = values.phone.trim();
      values.active = values.active === "true";

      if (!values.name || !values.email) {
        return alert("Nama dan email petugas wajib diisi.");
      }

      if (!WILAYAH.includes(values.wilayah)) {
        return alert("Pilih wilayah tugas yang valid.");
      }

      const emailExists = state.db.officers.some(
        officer => officer.email?.toLowerCase() === values.email
          && officer.id !== id
      );

      if (emailExists) {
        return alert("Email petugas sudah digunakan.");
      }
    }


    // SIMPAN DATA WARGA, RUMAH, DAN PETUGAS KE FIREBASE
    if (["resident", "house", "officer"].includes(type)) {
      try {
        let recordId = id;
        let record = { ...values };

        // ---------------- PETUGAS ----------------
        if (type === "officer") {
          const password = values.password || "";
          delete record.password;

          if (!id) {
            if (password.length < 8) {
              alert("Password awal minimal 8 karakter.");
              return;
            }

            // Buat akun Authentication tanpa mengeluarkan Admin.
            const credential = await createUserWithEmailAndPassword(
              staffAuth,
              values.email,
              password
            );

            recordId = credential.user.uid;

            await signOut(staffAuth);
          }

          record = {
            ...record,
            role: "petugas",
            status: "approved",
            active: values.active === true,
            updatedAt: new Date().toISOString()
          };

          if (!id) {
            record.createdAt = new Date().toISOString();
          }
        }

        // ---------------- WARGA / RUMAH ----------------
        else if (!id) {
          const prefix = type === "resident" ? "W" : "H";

          recordId = nextId(prefix, state.db[collection]);

          record.id = recordId;

          if (type === "house") {
            record.token = `rukun-house-${recordId}`;
            record.active = true;
          }
        } else {
          record.id = recordId;

          if (type === "house") {
            const oldHouse = state.db.houses.find(
              house => house.id === id
            );

            record.token =
              oldHouse?.token || `rukun-house-${recordId}`;

            record.active = true;
          }
        }

        // Petugas disimpan ke users/{uid}
        // Warga disimpan ke residents/{id}
        // Rumah disimpan ke houses/{id}
        const firebasePath =
          type === "officer"
            ? `users/${recordId}`
            : `${collection}/${recordId}`;

        await set(ref(database, firebasePath), record);

        await loadFirebaseData();

        closeModal();
        renderPage(state.page);

        showRukunToast(
          "Data warga berhasil disimpan",
          "Data berhasil disimpan ke Firebase.",
          "success"
        );

      } catch (error) {
        console.error("Gagal menyimpan data:", error);

        showRukunToast(
          "Gagal menyimpan data",
          "Periksa koneksi internet dan coba kembali.",
          "error"
        );
      }

      return;
    }

    // SETORAN DAN PENGELUARAN
    if (type === "deposit" || type === "expense") {
      values.amount = Number(values.amount);

      if (
        !Number.isFinite(values.amount) ||
        values.amount < (type === "expense" ? 1 : 0)
      ) {
        return alert("Jumlah uang tidak valid.");
      }

      values.createdAt = new Date().toISOString();

      if (type === "deposit") {
        values.id = nextId("S", state.db.deposits);
        values.officerId = state.user.id || "";
        values.officerName = state.user.name;
        values.note = (values.note || "").trim();
        values.officerConfirmed = values.officerConfirmed === "true";
        values.managerConfirmed = false;
        values.status = "Menunggu verifikasi";
      } else {
        values.id = nextId("E", state.db.expenses);
        values.description = values.description.trim();

        if (!values.description) {
          return alert("Keterangan pengeluaran wajib diisi.");
        }
      }

      state.db[collection].push(values);

      saveCollection(collection);
      closeModal();
      renderPage(state.page);

      return;
    }

    // EDIT DATA
    if (id) {
      const index = state.db[collection].findIndex(
        (record) => record.id === id
      );

      if (index < 0) return;

      const previous = state.db[collection][index];

      state.db[collection][index] = {
        ...previous,
        ...values
      };
    }

    // TAMBAH DATA BARU
    else {
      const prefix =
        type === "resident" ? "W" :
        type === "house" ? "H" : "P";

      const newRecord = {
        id: nextId(prefix, state.db[collection]),
        ...values
      };

      if (type === "house") {
        newRecord.token = `rukun-house-${newRecord.id}`;
      }

      if (type === "officer") {
        newRecord.active = values.active !== false;
      }

      state.db[collection].push(newRecord);
    }

    saveCollection(collection);
    closeModal();
    renderPage(state.page);
  }

  // =========================================================
  // HAPUS DATA
  // =========================================================

  async function deleteRecord(type, id) {
    const collection = ({
      resident: "residents",
      house: "houses",
      officer: "officers"
    })[type];

    if (!collection) return;

    if (
      type === "house" &&
      state.db.residents.some((resident) => resident.houseId === id)
    ) {
      alert(
        "Rumah masih terhubung dengan data warga. Pindahkan warga terlebih dahulu."
      );
      return;
    }

    if (
      type === "house" &&
      state.db.visits.some((visit) => visit.houseId === id)
    ) {
      alert(
        "Rumah memiliki riwayat kunjungan dan tidak dapat dihapus."
      );
      return;
    }

    const record = state.db[collection].find(
      (item) => item.id === id
    );

    if (!record) return;

  const recordLabel = type === "resident"
    ? "warga"
    : type === "house"
    ? "rumah"
    : "petugas";

  const confirmed = await showRukunConfirm(
    `Hapus ${recordLabel}`,
    `Apakah kamu yakin ingin menghapus ${recordLabel} ini? Tindakan ini tidak dapat dibatalkan.`,
    "Ya, Hapus"
  );

  if (!confirmed) return;

    try {
  if (type === "officer") {
    // Nonaktifkan profil Petugas di users/{uid}.
    await update(ref(database, `users/${id}`), {
      active: false,
      status: "disabled",
      updatedAt: new Date().toISOString()
    });

    await loadFirebaseData();

    renderPage(state.page);

    alert("Akun Petugas berhasil dinonaktifkan.");
    return;
  }

  await remove(ref(database, `${collection}/${id}`));

  await loadFirebaseData();

  renderPage(state.page);

  alert("Data berhasil dihapus dari Firebase.");

} catch (error) {
  console.error("Gagal menghapus data:", error);

  alert(
    "Gagal menghapus data Firebase: " +
    (error.message || "Periksa Security Rules.")
  );
}

    saveCollection(collection);
    renderPage(state.page);
  }

  // =========================================================
  // PENCARIAN DATA
  // =========================================================

  function filterTable(type, query) {
    const q = String(query || "").trim().toLowerCase();

    if (type === "resident") {
      const items = state.db.residents.filter((resident) => {
        return [
          resident.id,
          resident.name,
          resident.phone,
          getHouse(resident.houseId)?.code
        ].some((value) =>
          String(value || "").toLowerCase().includes(q)
        );
      });

      const target = $("residentTable");

      if (target) {
        target.innerHTML = table(
          ["ID Warga", "Nama Kepala Keluarga", "No. Telepon", "Rumah", "Aksi"],
          residentRows(items)
        );
      }
    }

  else if (type === "house") {
  const items = state.db.houses.filter((house) =>
    [
      house.id,
      house.code,
      house.address,
      house.head,
      house.wilayah
    ].some(value =>
      String(value || "").toLowerCase().includes(q)
    )
  );

  const target = $("houseTable");
  if (target) {
    target.innerHTML = table(
      ["Kode Rumah", "Alamat", "Kepala Keluarga",
       "Wilayah", "Status", "Aksi"],
      houseRows(items)
    );
  }

} else if (type === "officer") {
  const items = state.db.officers.filter((officer) =>
    [
      officer.id,
      officer.name,
      officer.email,
      officer.phone,
      officer.wilayah
    ].some(value =>
      String(value || "").toLowerCase().includes(q)
    )
  );

  const target = $("officerTable");
  if (target) {
    target.innerHTML = table(
      ["ID", "Nama", "Email", "Telepon",
       "Wilayah", "Status", "Aksi"],
      officerRows(items)
    );
    }
  }
}

  // =========================================================
  // CETAK QR RUMAH
  // =========================================================

  function getQrDataUrl(houseId) {
    const target = $("qr-" + houseId);

    return (
      target?.querySelector("canvas")?.toDataURL("image/png") ||
      target?.querySelector("img")?.src ||
      ""
    );
  }

  function printQr(houseIds) {
    const records = houseIds
      .map((id) => state.db.houses.find((house) => house.id === id))
      .filter(Boolean);

    if (!records.length) return;

    const cards = records.map((house) => {
      const qr = getQrDataUrl(house.id);

      return `
        <article>
          <h2>RUKUN</h2>
          <strong>${esc(house.code)}</strong>
          <p>${esc(house.address)}</p>

          ${
            qr
              ? `<img src="${qr}" alt="QR ${esc(house.code)}">`
              : `<p>QR tidak tersedia</p>`
          }

          <p>Scan QR untuk verifikasi kunjungan rumah</p>
        </article>
      `;
    }).join("");

    const printWindow = window.open(
      "",
      "_blank",
      "width=900,height=700"
    );

    if (!printWindow) {
      return alert("Izinkan pop-up browser untuk mencetak QR.");
    }

    printWindow.document.write(`
      <!doctype html>
      <html lang="id">
      <head>
        <meta charset="utf-8">
        <title>QR Rumah RUKUN</title>

        <style>
          body {
            font-family: Arial, sans-serif;
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 18px;
            padding: 24px;
          }

          article {
            text-align: center;
            border: 1px solid #bbb;
            padding: 16px;
            break-inside: avoid;
          }

          img {
            width: 150px;
            height: 150px;
          }

          p {
            font-size: 12px;
            color: #555;
          }

          @media print {
            body {
              padding: 0;
            }
          }
        </style>
      </head>

      <body>
        ${cards}

        <script>
          window.onload = () => window.print();
        <\/script>
      </body>
      </html>
    `);

    printWindow.document.close();
  }

  // =========================================================
  // EVENT LISTENER
  // =========================================================

  document.addEventListener("click", async (event) => {
      const startScanButton = event.target.closest("#startScan");

      if (startScanButton) {
        startQrScanner();
        return;
      }

      const stopScanButton = event.target.closest("#stopScan");

      if (stopScanButton) {
        stopQrScanner();
        return;
      }

    const pageButton = event.target.closest("[data-page]");

    if (pageButton) {
      renderPage(pageButton.dataset.page);
      $("sidebar")?.classList.remove("open");
      return;
    }

    const modalButton = event.target.closest("[data-modal]");

    if (modalButton) {
      openModal(modalButton.dataset.modal);
      return;
    }

    const editButton = event.target.closest("[data-edit]");

    if (editButton) {
      openModal(
        editButton.dataset.edit,
        editButton.dataset.id
      );
      return;
    }

    const deleteButton = event.target.closest("[data-delete]");

    if (deleteButton) {
      deleteRecord(
        deleteButton.dataset.delete,
        deleteButton.dataset.id
      );
      return;
    }

    if (event.target.closest("[data-close-modal]")) {
      closeModal();
      return;
    }

    const printOne = event.target.closest("[data-print-one]");

    if (printOne) {
      printQr([printOne.dataset.printOne]);
      return;
    }

    if (event.target.closest("[data-print-all]")) {
      printQr(state.db.houses.map((house) => house.id));
      return;
    }

        const deleteDepositButton = event.target.closest(
      "[data-delete-deposit]"
    );

    if (deleteDepositButton) {
      deleteDepositHistory(
        deleteDepositButton.dataset.deleteDeposit
      );

      return;
    }

    // KONFIRMASI PENERIMAAN SETORAN OLEH PENGURUS
    const confirmButton = event.target.closest(
      "[data-confirm-deposit]"
    );

    if (confirmButton) {
      const deposit = state.db.deposits.find(
        (item) => item.id === confirmButton.dataset.confirmDeposit
      );

      if (!deposit || deposit.managerConfirmed) return;

      const confirmed = await showRukunConfirm(
        "Konfirmasi penerimaan setoran",
        "Pastikan uang setoran dari Petugas sudah diterima secara langsung.",
        "Ya, Terima"
      );

    if (!confirmed) return;

      deposit.managerConfirmed = true;
      deposit.managerConfirmedAt = new Date().toISOString();
      deposit.status = "Terverifikasi";

      saveCollection("deposits");
      renderPage(state.page);
    }

    const approveButton = event.target.closest("[data-approve-user]");

    if (approveButton) {
      approveAccount(approveButton.dataset.approveUser);
      return;
    }

    const rejectButton = event.target.closest("[data-reject-user]");

    if (rejectButton) {
      rejectAccount(rejectButton.dataset.rejectUser);
      return;
    }
  });

  // SUBMIT FORM
  document.addEventListener("submit", async (event) => {
  if (event.target.id === "dataForm") {
    event.preventDefault();

    await saveModal(event.target);
  }
});

  // PENCARIAN
  document.addEventListener("input", (event) => {
    if (event.target.id === "residentSearch") {
      filterTable("resident", event.target.value);
    }

    if (event.target.id === "houseSearch") {
      filterTable("house", event.target.value);
    }

    if (event.target.id === "officerSearch") {
      filterTable("officer", event.target.value);
    }
  });

  // TUTUP MODAL DENGAN ESCAPE
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeModal();
    }
  });

  // =========================================================
  // LOGIN DEMO
  // =========================================================

 function showLoginPanel() {
  $("loginPanel")?.classList.remove("hidden");
  $("registerPanel")?.classList.add("hidden");

  $("loginError").textContent = "";
  $("registerError").textContent = "";
}

function showRegisterPanel() {
  $("loginPanel")?.classList.add("hidden");
  $("registerPanel")?.classList.remove("hidden");

  $("loginError").textContent = "";
  $("registerError").textContent = "";
}

function bindPasswordToggle() {
  const button = document.getElementById("togglePassword");
  const password = document.getElementById("password");

  if (!button || !password) {
    console.warn("Tombol atau input password tidak ditemukan.");
    return;
  }

  // Pastikan tombol tidak submit form login
  button.type = "button";

  const eyeOpen = `
    <svg viewBox="0 0 24 24"
      width="20" height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  `;

  const eyeClosed = `
    <svg viewBox="0 0 24 24"
      width="20" height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round">
      <path d="M3 3l18 18"/>
      <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/>
      <path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a15.5 15.5 0 0 1-3.1 3.8"/>
      <path d="M6.2 6.2C3.5 8.1 2 12 2 12s3.6 7 10 7a10.5 10.5 0 0 0 4.1-.8"/>
    </svg>
  `;

  button.innerHTML = eyeOpen;

  // Gunakan onclick agar event lama tidak menumpuk
  button.onclick = function (event) {
    event.preventDefault();
    event.stopPropagation();

    const showPassword = password.type === "password";

    password.type = showPassword ? "text" : "password";

    button.innerHTML = showPassword ? eyeClosed : eyeOpen;

    button.setAttribute(
      "aria-label",
      showPassword ? "Sembunyikan password" : "Tampilkan password"
    );

    button.setAttribute(
      "title",
      showPassword ? "Sembunyikan password" : "Tampilkan password"
    );
  };
}

function bindForgotPassword() {
  const forgotLink = $("forgotPasswordLink");
  const forgotPanel = $("forgotPasswordPanel");
  const forgotForm = $("forgotPasswordForm");
  const backToLogin = $("backToLogin");

  const loginForm = $("loginForm");

  if (!forgotLink || !forgotPanel || !forgotForm) {
    return;
  }

  // Tampilkan form lupa password
  forgotLink.addEventListener("click", (event) => {
    event.preventDefault();

    const loginEmail = $("email")?.value.trim() || "";

    $("forgotPasswordEmail").value = loginEmail;

    forgotPanel.hidden = false;

    if (loginForm) {
      loginForm.hidden = true;
    }
  });

  // Kembali ke halaman login
  backToLogin?.addEventListener("click", () => {
    forgotPanel.hidden = true;

    if (loginForm) {
      loginForm.hidden = false;
    }
  });

  // Kirim email reset password
  forgotForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = $("forgotPasswordEmail").value.trim();
    const message = $("forgotPasswordMessage");
    const button = $("sendResetEmailBtn");

    message.textContent = "";
    message.className = "";

    if (!email) {
      message.textContent = "Masukkan email terlebih dahulu.";
      message.className = "error";
      return;
    }

    button.disabled = true;
    button.textContent = "Mengirim...";

    try {
      auth.languageCode = "id";

      await sendPasswordResetEmail(auth, email);

      message.textContent =
        "Jika email terdaftar, link reset password akan dikirim. Silakan periksa inbox atau folder spam.";

      message.className = "success";
    } catch (error) {
      console.error("Reset password error:", error);

      message.textContent =
        "Gagal mengirim email. Periksa alamat email dan coba kembali.";

      message.className = "error";
    } finally {
      button.disabled = false;
      button.textContent = "Kirim Link Reset";
    }
  });
}

function showLoginMessage(message) {
  const error = $("loginError");
  if (error) error.textContent = message;
}

function firebaseErrorMessage(error) {
  const messages = {
    "auth/email-already-in-use": "Email sudah digunakan.",
    "auth/invalid-email": "Format email tidak valid.",
    "auth/weak-password": "Password terlalu lemah. Gunakan minimal 8 karakter.",
    "auth/invalid-credential": "Email atau password tidak sesuai.",
    "auth/user-disabled": "Akun ini dinonaktifkan.",
    "auth/too-many-requests": "Terlalu banyak percobaan. Coba lagi nanti.",
    "auth/network-request-failed": "Koneksi internet bermasalah.",
    "auth/operation-not-allowed": "Email/Password belum diaktifkan di Firebase."
  };

  return messages[error?.code] ||
    error?.message ||
    "Terjadi kesalahan. Silakan coba kembali.";
}

function login() {
  const form = $("loginForm");

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = $("username")?.value.trim();
    const password = $("password")?.value || "";
    const button = form.querySelector('[type="submit"]');

    showLoginMessage("");

    if (!email || !password) {
      showLoginMessage("Email dan password wajib diisi.");
      return;
    }

    button.disabled = true;

    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      console.error("Login Firebase gagal:", error);
      showLoginMessage(firebaseErrorMessage(error));
    } finally {
      button.disabled = false;
    }
  });

  $("toRegister")?.addEventListener("click", showRegisterPanel);
  $("toLogin")?.addEventListener("click", showLoginPanel);
}

function register() {
  const form = $("registerForm");

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const name = $("registerName")?.value.trim();
    const email = $("registerEmail")?.value.trim();
    const password = $("registerPassword")?.value || "";
    const confirmPassword = $("confirmPassword")?.value || "";

    const errorElement = $("registerError");
    const button = form.querySelector('[type="submit"]');

    if (errorElement) errorElement.textContent = "";

    if (!name || !email || !password || !confirmPassword) {
      if (errorElement) {
        errorElement.textContent = "Semua kolom wajib diisi.";
      }
      return;
    }

    if (password.length < 8) {
      if (errorElement) {
        errorElement.textContent = "Password minimal 8 karakter.";
      }
      return;
    }

    if (password !== confirmPassword) {
      if (errorElement) {
        errorElement.textContent = "Konfirmasi password tidak sama.";
      }
      return;
    }

    button.disabled = true;
    button.textContent = "Mendaftarkan...";

    registrationInProgress = true;

    try {
      const credential = await createUserWithEmailAndPassword(
        auth,
        email,
        password
      );

      const uid = credential.user.uid;

      await set(ref(database, `users/${uid}`), {
        name,
        email,
        role: "warga",
        status: "pending",
        active: false,
        createdAt: new Date().toISOString()
      });

      await signOut(auth);

      form.reset();

      showRegisterPanel();

      if (errorElement) {
        errorElement.textContent =
          "Pendaftaran berhasil dikirim. Silakan menunggu persetujuan Admin sebelum login.";
        errorElement.style.color = "#0f766e";
      }

    } catch (error) {
      console.error("Registrasi gagal:", error);

      if (errorElement) {
        errorElement.style.color = "#dc2626";
        errorElement.textContent = firebaseErrorMessage(error);
      }

    } finally {
      registrationInProgress = false;
      button.disabled = false;
      button.textContent = "Daftar Sekarang";
    }
  });
}

async function loadUserProfile(firebaseUser) {
  const snapshot = await get(
    ref(database, `users/${firebaseUser.uid}`)
  );

  if (!snapshot.exists()) {
    throw new Error("Profil pengguna belum terdaftar di Realtime Database.");
  }

  const profile = snapshot.val();
  const role = String(profile.role || "").toLowerCase();

  if (profile.status === "pending") {
    throw new Error(
      "Pendaftaran akun kamu sedang menunggu persetujuan Admin RUKUN."
    );
  }

  if (profile.status === "rejected") {
    throw new Error(
      "Pendaftaran akun kamu ditolak. Silakan hubungi Admin RUKUN."
    );
  }

  if (profile.active !== true) {
    throw new Error("Akun kamu belum aktif. Hubungi Admin RUKUN.");
  }

  if (!ROLE_INFO[role]) {
    throw new Error("Role akun tidak valid.");
  }

    return {
    id: firebaseUser.uid,
    uid: firebaseUser.uid,
    email: firebaseUser.email || profile.email || "",
    name: profile.name || firebaseUser.email,
    role,
    roleName: ROLE_INFO[role].name,
    houseId: profile.houseId || "",
    wilayah: profile.wilayah || ""
  };
}

async function initializeAuthentication() {
  try {
    await setPersistence(auth, browserLocalPersistence);

    onAuthStateChanged(auth, async (firebaseUser) => {
      if (registrationInProgress) return;

      if (!firebaseUser) {
        state.user = null;
        $("app")?.classList.add("hidden");
        $("loginPage")?.classList.remove("hidden");
        return;
      }

      try {
        const profile = await loadUserProfile(firebaseUser);
        showLoginMessage("");
        showApp(profile);

      } catch (error) {
        console.error("Pemeriksaan profil:", error);

        showLoginPanel();
        showLoginMessage(error.message);

        await signOut(auth);
      }
    });

  } catch (error) {
    console.error("Firebase gagal diinisialisasi:", error);
    showLoginMessage("Firebase gagal dihubungkan. Periksa konfigurasi.");
  }
}

  // =========================================================
  // KONTROL SHELL
  // =========================================================
    function bindShellControls() {
      const togglePassword = $("togglePassword");
      const password = $("password");

      if (!togglePassword || !password) return;

      togglePassword.onclick = function (event) {
        event.preventDefault();

        const showPassword = password.type === "password";

        password.type = showPassword ? "text" : "password";

        togglePassword.setAttribute(
          "aria-label",
          showPassword ? "Sembunyikan password" : "Tampilkan password"
        );

        togglePassword.setAttribute(
          "title",
          showPassword ? "Sembunyikan password" : "Tampilkan password"
        );

        const eyeIcon = togglePassword.querySelector(".eye-icon");

        if (eyeIcon) {
          eyeIcon.innerHTML = showPassword
            ? `
              <path d="M3 3l18 18"/>
              <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/>
              <path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a15 15 0 0 1-3.1 4.1"/>
              <path d="M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10.8 10.8 0 0 0 4-.8"/>
            `
            : `
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/>
              <circle cx="12" cy="12" r="3"/>
            `;
        }
      };

      $("logoutBtn")?.addEventListener("click", async () => {
    try {
      await signOut(auth);
      state.user = null;
      state.modal = null;
      closeModal();
      $("loginForm")?.reset();
      showLoginMessage("");
    } catch (error) {
      console.error("Logout gagal:", error);
      alert("Gagal logout. Periksa koneksi internet.");
    }
  });
  }



function showRukunToast(
  title,
  message,
  type = "success"
) {
  let container = document.getElementById("toastContainer");

  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "toast-container";
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = `rukun-toast ${type}`;

  const icon = type === "success"
    ? "✓"
    : type === "error"
    ? "!"
    : type === "warning"
    ? "⚠"
    : "i";

  toast.innerHTML = `
    <div class="toast-icon" aria-hidden="true"></div>

    <div class="toast-content">
      <p class="toast-title"></p>
      <p class="toast-message"></p>
    </div>

    <button
      type="button"
      class="toast-close"
      aria-label="Tutup notifikasi"
    >×</button>
  `;

  toast.querySelector(".toast-icon").textContent = icon;
  toast.querySelector(".toast-title").textContent =
    String(title ?? "Pemberitahuan");

  toast.querySelector(".toast-message").textContent =
    String(message ?? "");

  container.appendChild(toast);

  let closed = false;

  const closeToast = () => {
    if (closed) return;
    closed = true;

    toast.style.animation = "rukunToastOut .22s ease forwards";

    setTimeout(() => toast.remove(), 230);
  };

  toast.querySelector(".toast-close")
    .addEventListener("click", closeToast);

  setTimeout(closeToast, 4500);
}


// Mengubah semua alert browser menjadi toast RUKUN.
window.alert = (message) => {
  const text = String(message ?? "Pemberitahuan");
  const lower = text.toLowerCase();

  let type = "info";
  let title = "Informasi";

  if (
    /(berhasil|sukses|disimpan|dihapus|disetujui|terverifikasi|dinonaktifkan)/i
      .test(lower)
  ) {
    type = "success";
    title = "Berhasil";

  } else if (
    /(gagal|ditolak|akses ditolak|tidak dapat|tidak ditemukan|wajib|invalid|periksa|error)/i
      .test(lower)
  ) {
    type = "error";
    title = "Terjadi Kesalahan";

  } else if (
    /(yakin|pilih|belum|perhatian|tidak bisa)/i
      .test(lower)
  ) {
    type = "warning";
    title = "Perhatian";
  }

  showRukunToast(title, text, type);
};

  
function showRukunConfirm(
  title,
  message,
  confirmText = "Ya, Lanjutkan",
  cancelText = "Batal"
) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "rukun-confirm-overlay";

    const modal = document.createElement("div");
    modal.className = "rukun-confirm-modal";

    const heading = document.createElement("h3");
    heading.className = "rukun-confirm-title";
    heading.textContent = title;

    const description = document.createElement("p");
    description.className = "rukun-confirm-message";
    description.textContent = message;

    const actions = document.createElement("div");
    actions.className = "rukun-confirm-actions";

    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className =
      "rukun-confirm-btn rukun-confirm-cancel";
    cancelButton.textContent = cancelText;

    const confirmButton = document.createElement("button");
    confirmButton.type = "button";
    confirmButton.className =
      "rukun-confirm-btn rukun-confirm-danger";
    confirmButton.textContent = confirmText;

    function closeModal(result) {
      overlay.remove();
      resolve(result);
    }

    cancelButton.addEventListener("click", () => {
      closeModal(false);
    });

    confirmButton.addEventListener("click", () => {
      closeModal(true);
    });

    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        closeModal(false);
      }
    });

    actions.append(cancelButton, confirmButton);
    modal.append(heading, description, actions);
    overlay.appendChild(modal);

    document.body.appendChild(overlay);
    confirmButton.focus();
  });
}

  // =========================================================
  // INISIALISASI
  // =========================================================

  // Hapus properti NIK lama dari data warga lokal.
  saveCollection("residents");

  login();
  register();
  bindPasswordToggle();
  bindForgotPassword();
  bindShellControls();
  initializeAuthentication();

})();

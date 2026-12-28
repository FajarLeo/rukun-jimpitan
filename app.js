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
  push,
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

(async () => {

  const $ = (id) => document.getElementById(id);
  let registrationInProgress = false;
  const STORAGE_PREFIX = "rukun_";
  const COLLECTIONS = ["residents", "houses", "officers", "visits", "deposits", "expenses"];
  // Wilayah rumah tetap memakai nama kampung lama; pembagian tugas akun memakai RT.
  const WILAYAH = ["Kulonan", "Tengahan", "Wetanan"];
  const RT_TUGAS = ["RT 1", "RT 2"];
  let monitoringHistoryDate = "";

  // Samakan variasi penulisan wilayah dari data lama dan data baru.
  function normalizeWilayah(value) {
    const key = String(value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z]/g, "");

    if (key.includes("kulon")) return "Kulonan";
    if (key.includes("tengah")) return "Tengahan";
    if (key.includes("wetan")) return "Wetanan";
    return "";
  }

  // Pemetaan wilayah lama ke struktur RT baru tanpa mengubah data rumah/riwayat.
  function normalizeRT(value) {
    const raw = String(value || "").toLowerCase().trim();
    const key = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
    if (key.includes("rt1") || key.includes("rt01")) return "RT 1";
    if (key.includes("rt2") || key.includes("rt02")) return "RT 2";
    if (key.includes("kulon") || key.includes("tengah")) return "RT 1";
    if (key.includes("wetan")) return "RT 2";
    return "";
  }

  function getRTForWilayah(value) {
    return normalizeRT(value);
  }

  function getPetugasRT(user = state.user) {
    if (!user) return "";
    return normalizeRT(user.wilayahTugas || user.wilayah);
  }

  // Hak akses Pengurus kini berbasis RT, sambil membaca akun lama.
  function getPengurusWilayahTugas(user = state.user) {
    if (!user || user.role !== "pengurus") return [...RT_TUGAS];
    const assigned = Array.isArray(user.wilayahTugas) && user.wilayahTugas.length
      ? user.wilayahTugas
      : (user.wilayahTugas ? [user.wilayahTugas] : (user.wilayah ? [user.wilayah] : []));
    return [...new Set(assigned.map(normalizeRT).filter(Boolean))];
  }

  function isPendingManagerVerification(payment) {
    if (!payment || payment.managerConfirmed === true) return false;
    const status = String(payment.status || "tercatat").toLowerCase().trim();
    if (["terverifikasi", "verified", "ditolak", "dibatalkan"].includes(status)) {
      return false;
    }
    // Data lama yang belum memiliki flag officerSubmitted tetap dapat diverifikasi.
    return payment.officerSubmitted === true || payment.officerSubmitted === undefined;
  }

  function getWilayahLabel(regions) {
    if (!regions?.length) return "Belum ditentukan";
    const values = (Array.isArray(regions) ? regions : [regions]).map(normalizeRT).filter(Boolean);
    return [...new Set(values)].join(", ") || "Belum ditentukan";
  }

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
      ["Manajemen Pengurus", "♔"],
      ["QR Rumah", "▦"],
      ["Monitoring Kunjungan", "◷"],
      ["Rekap Jimpitan", "≡"],
      ["Riwayat Verifikasi", "✓"],
      ["Riwayat Jimpitan", "◷"],
      ["Kalender Kegiatan", "▦"]
    ],
    pengurus: [
      ["Dashboard", "▦"],
      ["Data Warga", "♙"],
      ["Verifikasi Setoran", "✓"],
      ["Riwayat Verifikasi", "◷"],
      ["Pemasukan", "＋"],
      ["Pengeluaran", "－"],
      ["Laporan Keuangan", "▤"],
      ["Monitoring Kunjungan", "⌂"],
      ["Riwayat Jimpitan", "◷"]
    ],
    petugas: [
      ["Beranda", "⌂"],
      ["Data Warga", "♙"],
      ["Scan QR", "▦"],
      ["Riwayat Kunjungan", "◷"],
      ["Riwayat Jimpitan", "≡"],
      ["Setoran", "⇧"]
    ],
    warga: [
      ["Beranda", "⌂"],
      ["Monitoring", "◷"],
      ["Riwayat Jimpitan", "≡"],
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
  state.db.events = [];

    function showAppLoading(message = "Menyiapkan aplikasi...") {
    const loading = $("appLoading");

    if (!loading) return;

    const text = $("loadingText");

    if (text) {
      text.textContent = message;
    }

    loading.classList.remove("hide");
  }

  function hideAppLoading() {
    const loading = $("appLoading");

    if (!loading) return;

    loading.classList.add("hide");
  }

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
    const [
      housesSnap,
      residentsSnap,
      usersSnap,
      visitsSnap,
      paymentsSnap,
      expensesSnap,
      eventsSnap
    ] = await Promise.all([
      get(ref(database, "houses")),
      get(ref(database, "residents")),
      get(ref(database, "users")),
      get(ref(database, "visits")),
      get(ref(database, "payments")),
      get(ref(database, "expenses")),
      get(ref(database, "events"))
    ]);

    // DATA RUMAH
    state.db.houses = housesSnap.exists()
      ? Object.entries(housesSnap.val()).map(([id, data]) => ({
          ...data,
          id
        }))
      : [];

    // DATA WARGA
    state.db.residents = residentsSnap.exists()
      ? Object.entries(residentsSnap.val()).map(([id, data]) => ({
          ...data,
          id
        }))
      : [];

    // DATA USERS
    const users = usersSnap.exists()
      ? usersSnap.val()
      : {};

    state.db.users = Object.entries(users).map(([uid, user]) => ({ ...user, id: uid, uid }));

    state.db.officers = Object.entries(users)
      .filter(([uid, user]) => user?.role === "petugas")
      .map(([uid, user]) => ({
        ...user,
        id: uid,
        uid
      }));

    state.db.pengurus = Object.entries(users)
      .filter(([uid, user]) => user?.role === "pengurus")
      .map(([uid, user]) => ({
        ...user,
        id: uid,
        uid
      }));

    // DATA KUNJUNGAN
    const visitsData = visitsSnap.exists()
      ? visitsSnap.val()
      : {};

    state.db.visits = [];

    Object.entries(visitsData).forEach(([date, houses]) => {
      Object.entries(houses || {}).forEach(([houseId, data]) => {
        state.db.visits.push({
          ...data,
          id: `${date}_${houseId}`,
          visitDate: date,
          houseId
        });
      });
    });

    // DATA PEMBAYARAN
    state.db.payments = paymentsSnap.exists()
      ? Object.entries(paymentsSnap.val()).map(([id, data]) => ({
          ...data,
          id
        }))
      : [];

    // DATA PENGELUARAN — Firebase menjadi sumber data utama
    state.db.expenses = expensesSnap.exists()
      ? Object.entries(expensesSnap.val()).map(([id, data]) => ({
          ...data,
          id
        }))
      : [];

    // KALENDER KEGIATAN
    state.db.events = eventsSnap.exists()
      ? Object.entries(eventsSnap.val()).map(([id, data]) => ({ ...data, id }))
      : [];

    // SIMPAN DATA
    saveCollection("expenses");
    saveCollection("houses");
    saveCollection("residents");
    saveCollection("officers");
    saveCollection("pengurus");
    saveCollection("visits");
    saveCollection("payments");

    console.log("Data Firebase berhasil dimuat");
    console.log("Total kunjungan:", state.db.visits.length);
    console.log("Total pembayaran:", state.db.payments.length);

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

  // =========================================================
// TABEL DENGAN PAGINATION OTOMATIS
// =========================================================
let tableSequence = 0;

function table(headers, rows, emptyText = "Belum ada data.") {
  const rowItems = String(rows || "")
    .split(/<\/tr>\s*/i)
    .map(row => row.trim())
    .filter(row => row.length > 0);

  const total = rowItems.length;
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const tableId = `rukun-table-${++tableSequence}`;

  const body = total
    ? rowItems.map((row, index) => {
        const cleanRow = row
          .replace(/^<tr[^>]*>/i, "")
          .replace(/<\/tr>\s*$/i, "");

        return `
          <tr
            data-pagination-row="${tableId}"
            ${index >= pageSize ? 'style="display:none"' : ""}
          >
            ${cleanRow}
          </tr>
        `;
      }).join("")
    : `
        <tr>
          <td class="table-empty" colspan="${headers.length}">
            ${esc(emptyText)}
          </td>
        </tr>
      `;

      const pagination = total > pageSize
        ? `
          <div
            class="rukun-pagination"
            data-pagination="${tableId}"
            data-page-size="${pageSize}"
            data-current-page="1"
            data-total="${total}"
          >
            <span class="rukun-pagination-info">
              Menampilkan 1–${Math.min(total, pageSize)} dari ${total} data
            </span>

            <div class="rukun-pagination-actions">
              <button
                type="button"
                class="rukun-page-btn"
                data-page-direction="-1"
                disabled
              >
                ‹ Sebelumnya
              </button>

              <span class="rukun-page-number">
                1 / ${totalPages}
              </span>

              <button
                type="button"
                class="rukun-page-btn"
                data-page-direction="1"
              >
                Berikutnya ›
              </button>
            </div>
          </div>
        `
        : "";

      return `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                ${headers.map(header =>
                  `<th>${esc(header)}</th>`
                ).join("")}
              </tr>
            </thead>

            <tbody>
              ${body}
            </tbody>
          </table>

          ${pagination}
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
  // AUTO REFRESH DATA SETIAP 5 MENIT
  // =========================================================

  let autoRefreshTimer = null;
  let isRefreshingData = false;

  function startAutoRefresh() {
    // Hindari interval ganda
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
    }

    autoRefreshTimer = setInterval(async () => {
      if (!state.user) return;
      if (document.hidden) return;
      if (isRefreshingData) return;

      isRefreshingData = true;

      try {
        const currentPage = state.page;

        // Muat ulang data Firebase
        await loadFirebaseData();

        // Jangan render ulang saat pengguna sedang mengisi form
        const activeElement = document.activeElement;
        const isEditing =
          activeElement &&
          ["INPUT", "TEXTAREA", "SELECT"].includes(activeElement.tagName);

        const openModal = document.querySelector(
          ".modal:not(.hidden), .modal-overlay:not(.hidden)"
        );

        if (isEditing || openModal) {
          console.log("Auto-refresh: halaman sedang digunakan.");
          return;
        }

        // Tampilkan data terbaru
        if (state.user && currentPage) {
          renderPage(currentPage);
        }

        console.log(
          "Auto-refresh berhasil:",
          new Date().toLocaleTimeString("id-ID")
        );

      } catch (error) {
        console.error("Auto-refresh gagal:", error);

      } finally {
        isRefreshingData = false;
      }
    }, 5 * 60 * 1000);
  }

  // =========================================================
  // LOGIN DAN SHELL APLIKASI
  // =========================================================

  function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value ?? "";
  }
     
    function buildLoginNotice() {
    const user = state.user;
    if (!user) return null;

    const payments = state.db.payments || [];
    let title = "Nosari Terkini";
    let description = "Berikut ringkasan yang perlu kamu perhatikan.";
    let items = [];
    let targetPage = "Beranda";

    if (user.role === "petugas") {
      targetPage = "Setoran";
      const own = payments.filter(p => String(p.officerId || "") === String(user.uid || user.id || ""));
      const pending = own.filter(p => p.officerSubmitted !== true && p.managerConfirmed !== true && !["terverifikasi", "verified", "ditolak", "dibatalkan"].includes(String(p.status || "").toLowerCase()));
      const total = pending.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      items.push({ label: "Transaksi jimpitan belum disetorkan", value: `${pending.length} transaksi` });
      items.push({ label: "Total nominal tanggungan setoran", value: rupiah(total) });
      description = pending.length ? "Masih ada hasil jimpitan yang perlu disetorkan kepada Pengurus." : "Tidak ada tanggungan setoran. Semua hasil jimpitan sudah diserahkan.";
    } else if (user.role === "pengurus") {
      targetPage = "Verifikasi Setoran";
      const assigned = getPengurusWilayahTugas(user);
      const pending = payments.filter(p => isPendingManagerVerification(p) && (!assigned.length || assigned.includes(normalizeRT(p.wilayah || getHouse(p.houseId)?.wilayah))));
      const total = pending.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      items.push({ label: "Setoran menunggu verifikasi", value: `${pending.length} transaksi` });
      items.push({ label: "Total nominal menunggu verifikasi", value: rupiah(total) });
      description = pending.length ? "Ada setoran petugas yang perlu diperiksa dan diverifikasi." : "Tidak ada setoran yang menunggu verifikasi.";
    } else if (user.role === "warga") {
      targetPage = "Keuangan";
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const obligation = days * 500;
      const myPayments = payments.filter(p => String(p.houseId || "") === String(user.houseId || "") && String(p.paymentDate || "").startsWith(monthKey));
      const paid = myPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const diff = Math.max(0, obligation - paid);
      items.push({ label: "Kewajiban jimpitan bulan ini", value: rupiah(obligation) });
      items.push({ label: "Sudah tercatat dibayar", value: rupiah(paid) });
      items.push({ label: "Sisa tanggungan pembayaran", value: rupiah(diff) });
      description = diff > 0 ? "Masih terdapat tanggungan pembayaran jimpitan bulan ini." : "Pembayaran jimpitan bulan ini sudah memenuhi kewajiban.";
    } else if (user.role === "admin") {
      targetPage = "Permintaan Akun";
      const pending = (state.db.users || []).filter(u => u.role === "warga" && (u.status === "pending" || u.active === false));
      items.push({ label: "Akun warga menunggu persetujuan", value: `${pending.length} akun` });
      description = pending.length ? "Ada pendaftaran warga yang perlu diperiksa dan disetujui." : "Tidak ada permintaan akun warga yang menunggu persetujuan.";
    }

    const upcomingEvents = getVisibleEvents(user).filter(event => event.status !== "completed" && new Date(event.startAt || 0).getTime() >= Date.now()).slice(0, 5);
    items.push({ label: "Agenda kegiatan mendatang", value: `${upcomingEvents.length} kegiatan` });
    return { title, description, items, targetPage, upcomingEvents, hasPending: items.some(item => !/^Rp\s?0/.test(item.value)) };
  }

  function showLoginNotice(force = false) {
    const notice = buildLoginNotice();
    if (!notice) return;
    const sessionKey = `rukun_login_notice_${state.user.uid || state.user.id}`;
    if (!force && sessionStorage.getItem(sessionKey)) return;
    if (!force) sessionStorage.setItem(sessionKey, "shown");

    document.getElementById("rukunLoginNotice")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "rukunLoginNotice";
    overlay.className = "rukun-login-notice-overlay";
    overlay.innerHTML = `
      <section class="rukun-login-notice" role="dialog" aria-modal="true" aria-labelledby="rukunLoginNoticeTitle">
        <div class="rukun-login-notice-mark">ⓘ</div>
        <h2 id="rukunLoginNoticeTitle">${esc(notice.title)}</h2>
        <p class="rukun-login-notice-desc">${esc(notice.description)}</p>
        <div class="rukun-login-notice-items">
          ${notice.items.map(item => `<div class="rukun-login-notice-item"><span>${esc(item.label)}</span><strong>${esc(item.value)}</strong></div>`).join("")}
        </div>
        ${notice.upcomingEvents?.length ? `<div class="rukun-notice-agenda"><h3>Agenda Kegiatan Mendatang</h3>${notice.upcomingEvents.map(item => `<article><strong>${esc(item.title || "Kegiatan Kampung")}</strong><span>${esc(formatEventDate(item.startAt))}</span><small>${esc(item.location || "Lokasi menyusul")} · ${esc(eventAudienceLabel(item.audience))}</small>${item.description ? `<p>${esc(item.description)}</p>` : ""}</article>`).join("")}</div>` : `<p class="rukun-notice-empty">Belum ada agenda kegiatan mendatang.</p>`}
        <div class="rukun-login-notice-actions">
          <button type="button" class="btn btn-danger btn-small" data-notice-close>Close</button>
          <button type="button" class="btn-edit-pengurus" data-notice-page>${notice.targetPage === "Beranda" ? "Lihat Beranda" : "Show Detail"}</button>
        </div>
      </section>`;
    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    overlay.querySelector("[data-notice-close]")?.addEventListener("click", close);
    overlay.addEventListener("click", event => { if (event.target === overlay) close(); });
    overlay.querySelector("[data-notice-page]")?.addEventListener("click", () => {
      close();
      renderPage(notice.targetPage);
    });
  }

  function installNoticeBell() {
    const topUser = $("topUser");
    if (!topUser) return;

    // Cari area identitas pengguna di header agar lonceng sejajar dengan profil.
    const host = topUser.parentElement;
    if (!host || document.getElementById("rukunNoticeBell")) return;

    const bell = document.createElement("button");
    bell.type = "button";
    bell.id = "rukunNoticeBell";
    bell.className = "rukun-notice-bell";
    bell.setAttribute("aria-label", "Buka informasi dan notifikasi RUKUN");
    bell.title = "Informasi dan notifikasi";
    bell.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span class="rukun-notice-bell-dot" aria-hidden="true"></span>`;
    bell.addEventListener("click", () => showLoginNotice(true));
    host.insertAdjacentElement("afterbegin", bell);
  }

  function installLoginNoticeStyles() {
    if (document.getElementById("rukunLoginNoticeStyles")) return;
    const style = document.createElement("style");
    style.id = "rukunLoginNoticeStyles";
    style.textContent = `
      .rukun-qr-camera-wrap{position:relative;width:100%;max-width:520px;margin:20px auto;overflow:hidden;border-radius:14px;background:#0f172a}
      .rukun-qr-camera-wrap #qr-reader{width:100%;min-height:0;border:0!important}
      .rukun-qr-camera-wrap #qr-reader video{display:block;width:100%!important;height:auto!important;object-fit:cover;border-radius:14px}
      .rukun-qr-camera-wrap #qr-reader__dashboard_section_csr span{color:#fff}
      .rukun-qr-torch{position:absolute;top:12px;right:12px;z-index:30;display:grid;place-items:center;width:44px;height:44px;padding:0;border:1px solid rgba(255,255,255,.3);border-radius:50%;background:rgba(15,23,42,.72);color:#fff;cursor:pointer;backdrop-filter:blur(7px);transition:background .18s,color .18s,transform .18s,border-color .18s}
      .rukun-qr-torch svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .rukun-qr-torch:hover:not(:disabled),.rukun-qr-torch:focus-visible{background:#0f766e;color:#fff;transform:scale(1.06);outline:2px solid rgba(204,251,241,.8);outline-offset:2px}
      .rukun-qr-torch[aria-pressed="true"]{background:#0f766e;border-color:#5eead4;color:#fff}
      .rukun-qr-torch:disabled{opacity:.45;cursor:not-allowed}
      .rukun-notice-bell{position:relative;display:inline-grid;place-items:center;width:34px;height:38px;flex:0 0 34px;margin:0 10px 0 0;padding:0;border:0;border-radius:0;background:transparent;color:#64748b;cursor:pointer;transition:color .18s,transform .18s;box-shadow:none;outline-offset:3px}
      .rukun-notice-bell:hover,.rukun-notice-bell:focus-visible{background:transparent;border:0;color:#0f766e;transform:translateY(-1px)}
      .rukun-notice-bell svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .rukun-notice-bell-dot{position:absolute;right:4px;top:5px;width:7px;height:7px;border:1.5px solid #fff;border-radius:50%;background:#ef4444}
      .rukun-login-notice-overlay{position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.58);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:20px}
      .rukun-login-notice{width:min(100%,470px);background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:26px;box-shadow:0 24px 70px rgba(15,23,42,.25);font-family:inherit;color:#1e293b;animation:rukunNoticeIn .2s ease-out}
      .rukun-login-notice-mark{width:44px;height:44px;border-radius:14px;background:#ccfbf1;color:#0f766e;display:grid;place-items:center;font-size:25px;font-weight:800;margin-bottom:14px}
      .rukun-login-notice h2{font-size:20px;line-height:1.35;margin:0 0 7px;font-weight:750}
      .rukun-login-notice-desc{font-size:14px;line-height:1.55;color:#64748b;margin:0 0 18px}
      .rukun-login-notice-items{display:grid;gap:9px}
      .rukun-login-notice-item{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 13px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;font-size:13px}
      .rukun-login-notice-item span{color:#475569}.rukun-login-notice-item strong{color:#0f766e;text-align:right;font-size:14px;white-space:nowrap}
      .rukun-login-notice-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:20px}
      .rukun-notice-agenda{margin-top:16px;padding-top:14px;border-top:1px solid #e2e8f0;display:grid;gap:8px}
      .rukun-notice-agenda h3{font-size:14px;color:#0f766e;margin:0 0 2px}
      .rukun-notice-agenda article{display:grid;gap:3px;padding:10px 12px;border:1px solid #ccfbf1;background:#f0fdfa;border-radius:11px}
      .rukun-notice-agenda article strong{font-size:13px;color:#134e4a}.rukun-notice-agenda article span,.rukun-notice-agenda article small,.rukun-notice-agenda article p,.rukun-notice-empty{font-size:12px;color:#64748b;margin:0}
      .rukun-event-editor{width:min(100%,620px);max-height:90vh;overflow:auto}.rukun-event-form{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px}.rukun-event-form label{display:grid;gap:6px;font-size:13px;color:#475569;font-weight:600}.rukun-event-form input,.rukun-event-form textarea,.rukun-event-form select{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:9px;padding:10px;font:inherit;color:#0f172a;background:#fff}.rukun-event-actions{grid-column:1/-1;display:flex;justify-content:flex-end;gap:8px;margin-top:6px}
      @media(max-width:560px){.rukun-event-form{grid-template-columns:1fr}.rukun-event-actions{grid-column:1}}
      @keyframes rukunNoticeIn{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
      @media(max-width:480px){.rukun-login-notice{padding:21px}.rukun-login-notice-item{align-items:flex-start;flex-direction:column;gap:4px}.rukun-login-notice-item strong{text-align:left}}
    `;
    document.head.appendChild(style);
  }

  async function showApp(user) {
    state.user = user;

    // Identitas pengguna yang sedang login
    const userName = user.name || user.email || "Pengguna";
    const roleName = ROLE_INFO[user.role]?.name || user.role;

    setText("sideName", userName);
    setText("sideRoleName", roleName);
    setText("sideAvatar", userName.charAt(0).toUpperCase());
    setText("sidebarRole", roleName.toUpperCase());
    setText("topUser", userName);
    setText("topAvatar", userName.charAt(0).toUpperCase());

    // Tampilkan loading terlebih dahulu
    showAppLoading("Memeriksa akun dan memuat data...");

    $("loginPage")?.classList.add("hidden");
    $("app")?.classList.add("hidden");

    try {
      await loadFirebaseData();

      startAutoRefresh();

      const handledQR = await handleDirectQRAccess();

      if (!handledQR) {
        renderPage(ROLE_INFO[user.role]?.start || "Dashboard");
      }

      // Tampilkan aplikasi setelah seluruh proses selesai
      $("app")?.classList.remove("hidden");
      installLoginNoticeStyles();
      installNoticeBell();
      installEventHandlers();
      showLoginNotice();

    } catch (error) {
      console.error("Gagal memuat aplikasi:", error);
      alert("Gagal memuat data Firebase. Periksa koneksi dan Security Rules.");

    } finally {
      hideAppLoading();
    }
  }

  async function handleDirectQRAccess() {
    const params = new URLSearchParams(window.location.search);

    const houseId = params.get("scan");
    const token = params.get("token");

    // Tidak ada parameter QR: lanjutkan login normal.
    if (!houseId || !token) return false;

    try {
      // Validasi identitas rumah di Firebase.
      const snapshot = await get(
        ref(database, `houses/${houseId}`)
      );

      if (!snapshot.exists()) {
        alert("Data rumah tidak ditemukan di Firebase.");
        return true;
      }

      const house = {
        id: houseId,
        ...snapshot.val()
      };

      if (house.active === false) {
        alert("QR rumah ini sedang dinonaktifkan.");
        return true;
      }

      if (
        String(house.qrToken || house.token || "") !==
        String(token)
      ) {
        alert("Token QR tidak valid atau sudah tidak berlaku.");
        return true;
      }

      // =====================================
      // WARGA
      // =====================================
      if (state.user.role === "warga") {
        renderPage(
          ROLE_INFO.warga?.start || "Dashboard"
        );

        alert(
          `QR rumah berhasil dibaca.\n\n` +
          `Kode Rumah: ${house.code || houseId}\n` +
          `Pemilik: ${house.head || "-"}\n` +
          `Alamat: ${house.address || "-"}\n\n` +
          `Anda masuk sebagai Warga. Pencatatan jimpitan hanya dapat dilakukan oleh Petugas.`
        );

        return true;
      }

      // =====================================
      // ADMIN DAN PENGURUS
      // =====================================
      if (
        state.user.role === "admin" ||
        state.user.role === "pengurus"
      ) {
        renderPage(
          ROLE_INFO[state.user.role]?.start || "Dashboard"
        );

        alert(
          "QR rumah berhasil dibaca. Fitur pencatatan jimpitan hanya tersedia untuk Petugas."
        );

        return true;
      }

      // =====================================
      // PETUGAS
      // =====================================
      if (state.user.role === "petugas") {

        // Periksa wilayah tugas.
        if (getRTForWilayah(house.wilayah) !== getPetugasRT()) {
          renderPage("Scan QR");

          alert(
            `Ditolak!\nRumah ini berada di wilayah ${house.wilayah || "belum ditentukan"}, sedangkan wilayah tugas kamu ${state.user.wilayah || "belum ditentukan"}.`
          );

          return true;
        }

        const today = todayKey();

        // Buka halaman Scan QR terlebih dahulu.
        renderPage("Scan QR");

        // Periksa apakah rumah sudah dikunjungi hari ini.
        const visitSnapshot = await get(
          ref(database, `visits/${today}/${houseId}`)
        );

        if (visitSnapshot.exists()) {
          alert(
            `Rumah ${house.code || houseId} sudah dikunjungi hari ini.`
          );

          return true;
        }

        // Siapkan data untuk pencatatan setelah QR berhasil divalidasi.
        pendingJimpitan = {
          houseId,
          houseCode: house.code || houseId,
          houseOwnerName: getHouseOwnerLabel(house),
          wilayah: house.wilayah,
          officerId: state.user.uid,
          officerName: state.user.name,
          visitDate: today,
          tokenValidated: true,
          qrToken: String(token)
        };

        // Tampilkan form setelah halaman Scan QR dirender.
        const form = $("jimpitanForm");
        const houseInfo = $("jimpitanHouseInfo");

        if (!form || !houseInfo) {
          console.error("Elemen form jimpitan tidak ditemukan.");

          alert(
            "Halaman Scan QR berhasil dibuka, tetapi form pencatatan tidak ditemukan."
          );

          return true;
        }

        houseInfo.textContent =
          `${pendingJimpitan.houseOwnerName || getHouseOwnerLabel(house)} - ${pendingJimpitan.wilayah || "-"}`;

        $("jimpitanAmount").value = "";
        $("jimpitanNote").value = "";

        form.hidden = false;

        const scanMessage = $("scanMessage");

        if (scanMessage) {
          scanMessage.textContent =
            "QR rumah berhasil divalidasi. Silakan masukkan nominal jimpitan.";

          scanMessage.className = "info-banner success";
        }

        // Hentikan kamera jika scanner sedang berjalan.
        if (typeof stopQrScanner === "function") {
          await stopQrScanner();
        }

        return true;
      }

      return true;

    } catch (error) {
      console.error("Pemeriksaan QR langsung gagal:", error);

      alert(
        "Gagal memeriksa QR rumah. Periksa koneksi dan izin Firebase."
      );

      return true;
    }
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

  function residentRows(items = state.db.residents, readOnly = false) {
    return items.map((resident) => `
      <tr>
        <td>${esc(resident.id)}</td>
        <td><strong>${esc(resident.name)}</strong></td>
        <td>${resident.gender === "female" ? "Perempuan" : "Laki-laki"}</td>
        <td>${esc(resident.phone || "—")}</td>
        <td>${esc(getHouse(resident.houseId)?.code || "Belum terhubung")}</td>
        <td>
          <div class="action-group">
            <button type="button" class="btn btn-secondary btn-small"
              data-resident-info="${esc(resident.id)}" title="Informasi pembayaran jimpitan">
              <span aria-hidden="true">ⓘ</span> Informasi
            </button>
            ${!readOnly ? `
              <button class="btn-edit-pengurus" data-edit="resident" data-id="${esc(resident.id)}">✎ Edit</button>
              <button class="btn btn-danger btn-small" data-delete="resident" data-id="${esc(resident.id)}">🗑 Hapus</button>
            ` : ""}
          </div>
        </td>
      </tr>
    `).join("");
  }

  function renderResidents(readOnly = false, wilayahFilter = null) {
    let residents = [...(state.db.residents || [])];
    if (Array.isArray(wilayahFilter)) {
      const allowedHouseIds = new Set((state.db.houses || [])
        .filter(house => wilayahFilter.includes(getRTForWilayah(house.wilayah)))
        .map(house => String(house.id)));
      residents = residents.filter(resident => allowedHouseIds.has(String(resident.houseId)));
    } else if (typeof wilayahFilter === "string" && wilayahFilter) {
      const allowedHouseIds = new Set((state.db.houses || [])
        .filter(house => getRTForWilayah(house.wilayah) === normalizeRT(wilayahFilter))
        .map(house => String(house.id)));
      residents = residents.filter(resident => allowedHouseIds.has(String(resident.houseId)));
    }

    const residentCount = residents.length;
    return shell(
      "Data Warga",
      readOnly
        ? "Lihat data warga dan informasi status pembayaran jimpitan. Data hanya dapat dilihat."
        : "Kelola data warga dan hubungannya dengan rumah.",
      `
        <div class="toolbar">
          <input class="search-box" id="residentSearch" placeholder="Cari nama atau nomor telepon...">
          ${!readOnly ? `<button class="btn btn-primary" data-modal="resident">＋ Tambah Warga</button>` : `<span class="status info">Mode lihat saja</span>`}
        </div>
        <div class="panel">
          <div class="section-head">
            <div>
              <h3>Daftar Warga</h3>
              <p class="panel-sub">Tekan Informasi untuk melihat status pembayaran jimpitan warga.</p>
            </div>
            ${statusPill(`${residentCount} warga`)}
          </div>
          <div id="residentTable">
            ${table(
              ["ID Warga", "Nama Warga", "Jenis Kelamin", "No. Telepon", "Rumah", "Aksi"],
              residentRows(residents, readOnly),
              "Belum ada data warga pada wilayah ini."
            )}
          </div>
        </div>
      `
    );
  }

  function openResidentInfoModal(residentId) {
    const resident = (state.db.residents || []).find(item => String(item.id) === String(residentId));
    if (!resident) return;
    const house = getHouse(resident.houseId);
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const obligation = daysInMonth * 500;
    const payments = (state.db.payments || []).filter(payment => {
      const dateKey = String(payment.paymentDate || payment.createdAt || "").slice(0, 10);
      return String(payment.houseId || "") === String(resident.houseId || "") && dateKey.startsWith(monthKey);
    }).sort((a, b) => String(b.paymentDate || b.createdAt || "").localeCompare(String(a.paymentDate || a.createdAt || "")));
    const paidTotal = payments.reduce((sum, payment) => sum + Math.max(0, Number(payment.amount || 0)), 0);
    const verifiedTotal = payments.filter(payment => payment.managerConfirmed === true || payment.status === "terverifikasi")
      .reduce((sum, payment) => sum + Math.max(0, Number(payment.amount || 0)), 0);
    const pendingTotal = payments.filter(payment => payment.managerConfirmed !== true && payment.status !== "terverifikasi")
      .reduce((sum, payment) => sum + Math.max(0, Number(payment.amount || 0)), 0);
    const remaining = Math.max(0, obligation - paidTotal);
    const statusText = paidTotal >= obligation ? "Lunas" : paidTotal > 0 ? "Belum lunas" : "Belum membayar";
    const statusType = paidTotal >= obligation ? "success" : paidTotal > 0 ? "warning" : "neutral";
    const rows = payments.map(payment => `
      <tr>
        <td>${esc(formatDate(payment.paymentDate || payment.createdAt?.slice(0, 10)))}</td>
        <td>${esc(rupiah(payment.amount))}</td>
        <td>${payment.managerConfirmed === true || payment.status === "terverifikasi" ? statusPill("Terverifikasi", "success") : statusPill("Menunggu verifikasi", "warning")}</td>
        <td>${esc(payment.officerName || "—")}</td>
      </tr>
    `).join("");

    closeModal(false);
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.id = "rukunModal";
    backdrop.innerHTML = `
      <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="residentInfoTitle">
        <div class="modal-head">
          <div><h3 id="residentInfoTitle">Informasi Pembayaran Jimpitan</h3><p class="panel-sub">${esc(resident.name)} · ${esc(house?.code || "Rumah belum terhubung")}</p></div>
          <button type="button" class="modal-close" data-close-modal aria-label="Tutup">&times;</button>
        </div>
        <div class="stats-grid">
          ${stat("Kewajiban Bulan Ini", rupiah(obligation), "◈")}
          ${stat("Total Tercatat", rupiah(paidTotal), "↗")}
          ${stat("Sisa Kewajiban", rupiah(remaining), "◷")}
        </div>
        <div class="panel" style="margin-top:16px">
          <div class="section-head"><h3>Status Pembayaran</h3>${statusPill(statusText, statusType)}</div>
          <div class="info-banner" style="margin-bottom:10px">Pembayaran terverifikasi: <strong>${esc(rupiah(verifiedTotal))}</strong><br>Menunggu verifikasi: <strong>${esc(rupiah(pendingTotal))}</strong></div>
          <p class="panel-sub">Periode ${esc(now.toLocaleDateString("id-ID", {month:"long", year:"numeric"}))} · Tarif ${esc(rupiah(500))} per hari (${daysInMonth} hari).</p>
        </div>
        <div class="panel" style="margin-top:16px">
          <div class="section-head"><h3>Rincian Transaksi Bulan Ini</h3>${statusPill(`${payments.length} transaksi`)}</div>
          ${table(["Tanggal", "Nominal", "Status", "Petugas"], rows, "Belum ada pembayaran jimpitan pada bulan ini.")}
        </div>
      </section>`;
    document.body.appendChild(backdrop);
  }

  function exportResidents() {
      const data = state.db.residents.map((resident, index) => ({
        "No": index + 1,
        "ID Warga": resident.id || "",
        "Nama Warga": resident.name || "",
        "Jenis Kelamin": resident.gender === "female" ? "Perempuan" : "Laki-laki",
        "No. Telepon": resident.phone || "",
        "Rumah": getHouse(resident.houseId)?.code || "Belum terhubung"
      }));

      exportToExcel(
        data,
        "Data_Warga_RUKUN",
        "Data Warga"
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
      <td>${esc(normalizeRT(house.wilayah) || "Belum ditentukan")}</td>
      <td>${statusPill("Terdaftar", "success")}</td>
      <td>
        <div class="action-group">
          <button class="btn-edit-pengurus"
            data-edit="house" data-id="${esc(house.id)}">✎ Edit</button>
          <button class="btn btn-danger btn-small"
            data-delete="house" data-id="${esc(house.id)}">🗑 Hapus</button>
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
      <td>${esc(normalizeRT(officer.wilayahTugas || officer.wilayah) || "—")}</td>
      <td>
        ${statusPill(
          officer.active ? "Aktif" : "Nonaktif",
          officer.active ? "success" : "neutral"
        )}
      </td>
      <td>
        <div class="action-group">
          <button class="btn-edit-pengurus"
            data-edit="officer" data-id="${esc(officer.id)}">✎ Edit</button>
          <button class="btn btn-danger btn-small"
            data-delete="officer" data-id="${esc(officer.id)}">🗑 Hapus</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function renderOfficers() {
  const regionStats = RT_TUGAS.map((wilayah) => {
    const total = state.db.officers.filter(
      officer => normalizeRT(officer.wilayahTugas || officer.wilayah) === wilayah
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
// ADMIN: MANAJEMEN PENGURUS
// =========================================================
  function renderPengurusManagement() {
    const pengurus = state.db.pengurus || [];

    return shell(
      "Manajemen Pengurus",
      "Kelola akun Pengurus Jimpitan Nosari.",
      `
        <div class="toolbar">
          <button class="btn btn-primary" data-modal="pengurus">
            ＋ Tambah Pengurus
          </button>
        </div>

        <div class="panel pengurus-panel">
          <div class="section-head">
            <h3>Daftar Pengurus</h3>

            <span class="pengurus-count">
              ${pengurus.length} Pengurus
            </span>
          </div>

          ${
            pengurus.length
              ? `
                <div class="pengurus-table-wrap">
                  <table class="pengurus-table">
                    <thead>
                      <tr>
                        <th>No.</th>
                        <th>Nama Pengurus</th>
                        <th>Email</th>
                        <th>Nomor Telepon</th>
                        <th>Wilayah Tugas</th>
                        <th>Status</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>

                    <tbody>
                      ${pengurus.map((item, index) => `
                        <tr>
                          <td class="pengurus-number">
                            ${index + 1}
                          </td>

                          <td>
                            <span class="pengurus-name">
                              ${esc(item.name || "-")}
                            </span>
                          </td>

                          <td class="pengurus-email">
                            ${esc(item.email || "-")}
                          </td>

                          <td>
                            ${esc(item.phone || "-")}
                          </td>

                          <td>${esc(getWilayahLabel(item.wilayahTugas || (item.wilayah ? [item.wilayah] : [])))}</td>

                          <td>
                            <span class="pengurus-status ${
                              item.active === true
                                ? "is-active"
                                : "is-inactive"
                            }">
                              ${
                                item.active === true
                                  ? "Aktif"
                                  : "Nonaktif"
                              }
                            </span>
                          </td>

                          <td>
                            <div class="pengurus-action">
                              <button
                                type="button"
                                class="btn-edit-pengurus"
                                data-edit-pengurus="${esc(item.id)}"
                              >
                                ✎ Edit
                              </button>

                              <button
                                type="button"
                                class="btn-delete-pengurus"
                                data-delete-pengurus="${esc(item.id)}"
                              >
                                🗑 Hapus
                              </button>
                            </div>
                          </td>
                        </tr>
                      `).join("")}
                    </tbody>
                  </table>
                </div>
              `
              : `
                <div class="pengurus-empty">
                  <div class="pengurus-empty-icon">♙</div>
                  <h4>Belum ada Pengurus</h4>
                  <p>Silakan tambahkan akun Pengurus terlebih dahulu.</p>
                </div>
              `
          }
        </div>
      `
    );
  }

  // =========================================================
  // ADMIN: QR RUMAH
  // =========================================================
  function getHouseOwnerLabel(house) {
    const resident = (state.db.residents || []).find(item =>
      String(item.houseId || "") === String(house.id)
    ) || (state.db.residents || []).find(item =>
      String(item.name || "").trim().toLowerCase() === String(house.head || "").trim().toLowerCase()
    );

    const name = resident?.name || house.head || "-";
    if (!resident || !name || name === "-") return name;
    const prefix = resident.gender === "female" ? "Ibu" : "Bp";
    return `${prefix} ${name}`;
  }

  function renderQR() {
    const cards = state.db.houses.map((house) => `
      <article class="qr-card">

        <h2>e-JIMPITAN</h2>

        <strong class="house-code">
          ${esc(house.code || house.id)}
        </strong>

        <div class="owner-name">
          ${esc(getHouseOwnerLabel(house))}
        </div>

        <div
          class="qr-image"
          id="qr-${esc(house.id)}"
        ></div>

        <div class="house-address">
          ${esc(house.address || "-")}
        </div>

        <div class="house-region">
          Wilayah: ${esc(normalizeRT(house.wilayah) || "Belum ditentukan")}
        </div>

        <p class="qr-caption">
          Scan QR untuk verifikasi kunjungan rumah
        </p>

        <button
          class="btn btn-secondary btn-small"
          data-print-one="${esc(house.id)}"
        >
          Cetak QR
        </button>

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
  const today = todayKey();
  const todayVisits = state.db.visits.filter(visit => visit.visitDate === today);
  const visitedIds = new Set(todayVisits.map(visit => visit.houseId));
  const rtStats = RT_TUGAS.map(rt => {
    const houses = state.db.houses.filter(h => normalizeRT(h.wilayah) === rt);
    const visited = houses.filter(h => visitedIds.has(h.id)).length;
    return { rt, total: houses.length, visited, pending: houses.length - visited };
  });
  const total = rtStats.reduce((n, x) => n + x.total, 0);
  const visited = rtStats.reduce((n, x) => n + x.visited, 0);
  const pct = total ? Math.round(visited / total * 100) : 0;
  const pie = `conic-gradient(#0f766e 0 ${pct}%, #e2e8f0 ${pct}% 100%)`;
  const rows = state.db.houses.map(h => {
    const v = todayVisits.find(x => x.houseId === h.id);
    const officer = state.db.officers.find(x => x.id === v?.officerId);
    return `<tr><td><strong>${esc(h.code || h.id)}</strong></td><td>${esc(h.head || 'Belum ada nama kepala keluarga')}</td><td>${esc(normalizeRT(h.wilayah) || '—')}</td><td>${esc(officer?.name || '—')}</td><td>${esc(v ? formatDateTime(v.createdAt) : '—')}</td><td>${statusPill(v ? 'Sudah Dikunjungi' : 'Belum Dikunjungi', v ? 'success' : 'warning')}</td></tr>`;
  }).join('');
  const historyDate = monitoringHistoryDate || today;
  const history = state.db.visits.filter(v => v.visitDate === historyDate).sort((a,b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const historyRows = history.map(v => `<tr><td>${esc(v.visitDate ? formatDate(v.visitDate + 'T00:00:00') : '—')}</td><td>${esc(v.houseCode || getHouse(v.houseId)?.code || '—')}</td><td>${esc(normalizeRT(v.wilayah || getHouse(v.houseId)?.wilayah) || '—')}</td><td>${esc(v.officerName || '—')}</td><td>${esc(formatDateTime(v.createdAt))}</td><td>${esc(rupiah(v.amount))}</td></tr>`).join('');
  return shell('Monitoring Kunjungan', 'Pantau progres kunjungan rumah berdasarkan RT.', `
    <div class="stats-grid">${stat('Total Rumah', total, '⌂')}${stat('Sudah Dikunjungi', visited, '✓')}${stat('Belum Dikunjungi', total - visited, '◷')}</div>
      <div class="panel monitoring-progress-panel">
        <div class="section-head monitoring-progress-head">
          <h3>Progress Kunjungan Hari Ini</h3>
          <span class="monitoring-date-pill">${formatDate()}</span>
        </div>

        <div class="monitoring-progress-layout">

          <!-- DIAGRAM PIE -->
          <div
            class="monitoring-pie"
            style="background:${pie}"
          >
            <div class="monitoring-pie-center">
              <strong>${pct}%</strong>
              <small>Terkunjungi</small>
            </div>
          </div>

          <!-- KETERANGAN DAN KARTU RT -->
          <div class="monitoring-progress-side">

            <div class="monitoring-legend">
              <div class="monitoring-legend-row">
                <span class="monitoring-legend-dot visited"></span>
                <span>
                  Sudah dikunjungi:
                  <b>${visited}</b> rumah
                </span>
              </div>

              <div class="monitoring-legend-row">
                <span class="monitoring-legend-dot pending"></span>
                <span>
                  Belum dikunjungi:
                  <b>${total - visited}</b> rumah
                </span>
              </div>

              <div class="monitoring-total">
                Total: ${total} rumah
              </div>
            </div>

            <!-- KARTU RT DI SEBELAH KANAN KETERANGAN -->
            <div class="monitoring-rt-grid">
              ${rtStats.map(x => `
                <div class="monitoring-rt-card">
                  <h3>${x.rt}</h3>

                  <strong>
                    ${x.total
                      ? Math.round(x.visited / x.total * 100)
                      : 0}%
                  </strong>

                  <p>
                    ${x.visited} dari ${x.total} rumah dikunjungi ·
                    ${x.pending} belum
                  </p>
                </div>
              `).join("")}
            </div>

          </div>
        </div>
      </div>

    <details class="panel" style="margin-top:16px"><summary style="cursor:pointer;font-weight:700;color:#0f766e;padding:4px 0">Rincian Kunjungan Hari Ini <span class="panel-sub"></span></summary><div style="margin-top:16px">${table(['Kode Rumah','Nama Kepala Keluarga','RT','Petugas','Waktu Kunjungan','Status'],rows)}</div></details>
    <div class="panel"><div class="section-head"><div><h3>Riwayat Kunjungan</h3><p class="panel-sub">Pilih tanggal untuk melihat rincian kunjungan.</p></div><input type="date" id="monitoring-history-date" value="${esc(historyDate)}" style="min-height:40px;padding:8px 12px;border:1px solid #cbd5e1;border-radius:9px"></div>${table(['Tanggal','Rumah','RT','Petugas','Waktu Scan','Jumlah Jimpitan'],historyRows,'Tidak ada kunjungan pada tanggal ini.')}</div>
  `);
}

  // =========================================================
  // ADMIN: REKAP JIMPITAN
  // =========================================================
  function renderRekap() {
    // Rekap hanya dapat dikelola oleh Admin.
    if (state.user?.role !== "admin") {
      return shell(
        "Rekap Jimpitan",
        "Akses hanya tersedia untuk Admin.",
        `<div class="panel">Akses ditolak.</div>`
      );
    }

    const visits = state.db.visits
      .slice()
      .sort((a, b) =>
        new Date(b.createdAt) - new Date(a.createdAt)
      );

    const total = visits.reduce(
      (sum, visit) => sum + (Number(visit.amount) || 0),
      0
    );

    const rows = visits.map((visit) => `
      <tr>
        <td>${esc(formatDate(visit.visitDate))}</td>
        <td>${esc(getHouse(visit.houseId)?.code || "—")}</td>
        <td>${esc(visit.officerName || "—")}</td>
        <td>${esc(visit.note || "—")}</td>
        <td>${esc(rupiah(visit.amount))}</td>
        <td>
          <div class="visit-action">
            <button
              type="button"
              class="btn-edit-visit"
              data-edit-visit="${esc(visit.id)}"
            >
              ✎ Edit
            </button>

            <button
              type="button"
              class="btn-delete-visit"
              data-delete-visit="${esc(visit.id)}"
            >
              🗑 Hapus
            </button>
          </div>
        </td>
      </tr>
    `).join("");

    return shell(
      "Rekap Jimpitan",
      "Ringkasan catatan jimpitan yang dimasukkan petugas.",
      `
        <div class="stats-grid">
          ${stat("Total Catatan", visits.length, "≡")}
          ${stat("Total Jimpitan", rupiah(total), "＋")}
        </div>

        <div class="panel">
          <h3>Rincian Jimpitan</h3>
          ${table(
            [
              "Tanggal",
              "Rumah",
              "Petugas",
              "Keterangan",
              "Jumlah",
              "Aksi"
            ],
            rows
          )}
        </div>
      `
    );
  }


async function deleteVisitRecord(visitId) {
  // Pastikan hanya Admin yang dapat menghapus.
  if (state.user?.role !== "admin") {
    showRukunToast(
      "Akses ditolak",
      "Hanya Admin yang dapat menghapus rincian jimpitan.",
      "warning"
    );
    return;
  }

  const visit = state.db.visits.find(
    item => item.id === visitId
  );

  if (!visit) {
    showRukunToast(
      "Data tidak ditemukan",
      "Rincian jimpitan yang dipilih tidak ditemukan.",
      "warning"
    );
    return;
  }

  const confirmed = await showRukunConfirm(
    "Hapus rincian jimpitan",
    `Hapus jimpitan rumah ${getHouse(visit.houseId)?.code || "—"} tanggal ${formatDate(visit.visitDate)} sebesar ${rupiah(visit.amount)}? Data pembayaran terkait juga akan dihapus.`,
    "Ya, Hapus"
  );

  if (!confirmed) return;

  try {
    const updates = {};

    updates[`visits/${visit.visitDate}/${visit.houseId}`] = null;

    if (visit.paymentId) {
      updates[`payments/${visit.paymentId}`] = null;
    }

    await update(ref(database), updates);

    await loadFirebaseData();
    renderPage("Rekap Jimpitan");

    showRukunToast(
      "Berhasil dihapus",
      "Rincian jimpitan dan pembayaran terkait berhasil dihapus.",
      "success"
    );

  } catch (error) {
    console.error("Gagal menghapus rincian jimpitan:", error);

    showRukunToast(
      "Gagal menghapus",
      error.message || "Periksa koneksi dan izin Firebase.",
      "error"
    );
  }
}

  // =========================================================
  // ADMIN: RIWAYAT VERIFIKASI
  // =========================================================

  let selectedVerificationHistoryDate = "";

  function renderVerificationHistory() {
    const role = state.user?.role;
    let payments = (state.db.payments || []).slice();

    // Batasi data sesuai hak akses masing-masing role.
    if (role === "petugas") {
      const uid = String(state.user.uid || state.user.id || "");
      payments = payments.filter(item => String(item.officerId || "") === uid);
    } else if (role === "warga") {
      payments = payments.filter(item =>
        String(item.houseId || "") === String(state.user.houseId || "")
      );
    } else if (role === "pengurus") {
      const allowed = getPengurusWilayahTugas();
      payments = payments.filter(item =>
        allowed.includes(normalizeRT(item.wilayah))
      );
    }

    const selectedDate = selectedVerificationHistoryDate;

    // Riwayat hanya ditampilkan setelah tanggal dipilih.
    if (selectedDate) {
      payments = payments.filter(payment =>
        String(payment.paymentDate || payment.createdAt?.slice(0, 10) || "") === selectedDate
      );
    } else {
      payments = [];
    }

    payments.sort((a, b) =>
      String(b.managerConfirmedAt || b.createdAt || "").localeCompare(
        String(a.managerConfirmedAt || a.createdAt || "")
      )
    );

    const verifiedCount = payments.filter(payment =>
      payment.status === "terverifikasi" || payment.managerConfirmed === true
    ).length;
    const pendingCount = payments.length - verifiedCount;

    const rows = payments.map(payment => {
      const isVerified =
        payment.status === "terverifikasi" || payment.managerConfirmed === true;

      const managerProfile = (state.db.users || []).find(user =>
        String(user.uid || user.id || "") === String(payment.managerConfirmedBy || "")
      );

      const verifiedByName =
        payment.managerConfirmedName ||
        managerProfile?.name ||
        managerProfile?.displayName ||
        "—";

      return `
        <tr>
          <td>${esc(formatDate(payment.paymentDate || payment.createdAt?.slice(0, 10)))}</td>
          <td>${esc(payment.houseCode || getHouse(payment.houseId)?.code || "—")}</td>
          <td>${esc(payment.officerName || "—")}</td>
          <td>${esc(rupiah(payment.amount))}</td>
          <td>${statusPill(
            isVerified ? "Terverifikasi" : "Menunggu Verifikasi",
            isVerified ? "success" : "warning"
          )}</td>
          <td>${esc(isVerified ? verifiedByName : "—")}</td>
          <td>${esc(
            isVerified && payment.managerConfirmedAt
              ? formatDateTime(payment.managerConfirmedAt)
              : "—"
          )}</td>
        </tr>
      `;
    }).join("");

    const historyContent = selectedDate
      ? `
          <div class="stats-grid">
            ${stat("Total Transaksi", payments.length, "▤")}
            ${stat("Terverifikasi", verifiedCount, "✓")}
            ${stat("Menunggu Verifikasi", pendingCount, "◷")}
          </div>
          ${table(
            ["Tanggal Scan", "Rumah", "Petugas", "Jumlah", "Status Verifikasi", "Diverifikasi Oleh", "Waktu Verifikasi"],
            rows,
            "Tidak ada riwayat verifikasi pada tanggal ini."
          )}
        `
      : `
          <div class="empty-state">
            <div style="font-size:28px;margin-bottom:8px">◷</div>
            <strong>Pilih tanggal riwayat</strong>
            <p class="panel-sub">Riwayat verifikasi akan ditampilkan setelah tanggal dipilih.</p>
          </div>
        `;

    return shell(
      "Riwayat Verifikasi",
      "Pilih tanggal untuk melihat status verifikasi setoran jimpitan.",
      `
        <div class="panel">
          <div class="section-head">
            <div>
              <h3>Filter Tanggal Riwayat</h3>
              <p class="panel-sub">Tampilkan riwayat berdasarkan tanggal pemindaian QR.</p>
            </div>
            ${selectedDate ? statusPill(`${payments.length} transaksi`) : ""}
          </div>

          <div class="form-group" style="max-width:280px;margin-bottom:20px">
            <label for="verificationHistoryDate">Tanggal riwayat</label>
            <input
              type="date"
              id="verificationHistoryDate"
              class="field-control"
              value="${esc(selectedDate)}"
            >
          </div>

          ${historyContent}
        </div>
      `
    );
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
  
let selectedJimpitanHistoryDate = "";

function renderJimpitanHistory() {
  const selectedDate = selectedJimpitanHistoryDate;
  let payments = (state.db.payments || []).slice();
  const role = state.user?.role;

  if (role === "petugas") {
    const uid = String(state.user.uid || state.user.id || "");
    payments = payments.filter(item => String(item.officerId || "") === uid);
  } else if (role === "warga") {
    payments = payments.filter(item => String(item.houseId || "") === String(state.user.houseId || ""));
  } else if (role === "pengurus") {
    const allowed = getPengurusWilayahTugas();
    payments = payments.filter(item => allowed.includes(normalizeRT(item.wilayah)));
  }

  // Riwayat baru ditampilkan setelah pengguna memilih tanggal.
  if (selectedDate) {
    payments = payments.filter(item =>
      String(item.paymentDate || item.createdAt?.slice(0, 10) || "") === selectedDate
    );
  } else {
    payments = [];
  }

  payments.sort((a, b) =>
    String(b.paymentDate || b.createdAt || "").localeCompare(String(a.paymentDate || a.createdAt || ""))
  );

  const rows = payments.map(payment => {
    const verified = payment.managerConfirmed === true || payment.status === "terverifikasi";
    const submitted = payment.officerSubmitted === true || verified;
    return `<tr><td>${esc(formatDate(payment.paymentDate || payment.createdAt?.slice(0, 10)))}</td><td>${esc(payment.houseCode || getHouse(payment.houseId)?.code || "—")}</td><td>${esc(payment.officerName || "—")}</td><td>${esc(payment.wilayah || "—")}</td><td>${esc(rupiah(payment.amount))}</td><td>${statusPill(verified ? "Terverifikasi" : submitted ? "Menunggu verifikasi" : "Belum disetorkan", verified ? "success" : "warning")}</td></tr>`;
  }).join("");

  const historyContent = selectedDate
    ? table(["Tanggal Scan", "Rumah", "Petugas", "Wilayah", "Jumlah", "Status"], rows, "Tidak ada riwayat jimpitan pada tanggal ini.")
    : `<div class="empty-state">Silakan pilih tanggal untuk melihat riwayat jimpitan.</div>`;

  return shell(
    "Riwayat Jimpitan",
    "Pilih tanggal untuk melihat catatan jimpitan sesuai tanggal pemindaian QR.",
    `<div class="panel">
      <div class="section-head">
        <h3>Filter Tanggal Riwayat</h3>
        ${selectedDate ? statusPill(`${payments.length} transaksi`) : ""}
      </div>
      <div class="form-group" style="max-width:280px">
        <label for="jimpitanHistoryDate">Tanggal riwayat</label>
        <input type="date" id="jimpitanHistoryDate" class="field-control" value="${esc(selectedDate)}">
      </div>
      ${historyContent}
    </div>`
  );
}


function formatEventDate(value) {
  if (!value) return "Belum ditentukan";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("id-ID", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function eventAudienceLabel(audience) {
  return ({ all: "Seluruh warga", rt1: "RT 1", rt2: "RT 2", petugas: "Petugas", pengurus: "Pengurus" })[audience || "all"] || "Seluruh warga";
}

function getVisibleEvents(user = state.user) {
  const house = user?.houseId ? getHouse(user.houseId) : null;
  const userRT = normalizeRT(user?.wilayahTugas || user?.wilayah || house?.wilayah);
  return (state.db.events || []).filter(item => {
    if (item.status === "cancelled") return false;
    if (user?.role === "admin") return true;
    const audience = item.audience || "all";
    if (audience === "all") return true;
    if (audience === "petugas" && user?.role === "petugas") return true;
    if (audience === "pengurus" && user?.role === "pengurus") return true;
    if (audience === "rt1" && userRT === "RT 1") return true;
    if (audience === "rt2" && userRT === "RT 2") return true;
    return false;
  }).sort((a,b) => new Date(a.startAt || 0) - new Date(b.startAt || 0));
}

function renderEventsManagement() {
  const events = (state.db.events || []).slice().sort((a,b) => new Date(a.startAt || 0) - new Date(b.startAt || 0));
  return `
    <div class="page-heading">
      <div><h2>Kalender Kegiatan</h2><p>Informasi agenda dan kegiatan kampung.</p></div>
      <button type="button" class="btn btn-primary" data-event-add>＋ Tambah Kegiatan</button>
    </div>
    <div class="card"><div class="table-responsive"><table class="data-table">
      <thead><tr><th>Nama Kegiatan</th><th>Waktu</th><th>Lokasi</th><th>Ditujukan</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody>${events.length ? events.map(item => `<tr>
        <td><strong>${esc(item.title || "-")}</strong><br><small>${esc(item.description || "")}</small></td>
        <td>${esc(formatEventDate(item.startAt))}${item.endAt ? `<br>s.d. ${esc(formatEventDate(item.endAt))}` : ""}</td>
        <td>${esc(item.location || "-")}</td><td>${esc(eventAudienceLabel(item.audience))}</td>
        <td>${item.status === "completed" ? "Selesai" : item.status === "cancelled" ? "Dibatalkan" : "Akan datang"}</td>
        <td><button class="btn btn-secondary btn-small" data-event-edit="${esc(item.id)}">Edit</button> <button class="btn btn-danger btn-small" data-event-delete="${esc(item.id)}">Hapus</button></td>
      </tr>`).join("") : `<tr><td colspan="6" class="text-center">Belum ada kegiatan.</td></tr>`}</tbody>
    </table></div></div>`;
}

function openEventEditor(id = "") {
  const item = (state.db.events || []).find(event => event.id === id) || {};
  const localDate = value => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : new Date(date.getTime() - date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  };
  document.getElementById("rukunEventEditor")?.remove();
  const overlay = document.createElement("div");
  overlay.id = "rukunEventEditor";
  overlay.className = "rukun-login-notice-overlay";
  overlay.innerHTML = `<section class="rukun-login-notice rukun-event-editor"><h2>${id ? "Edit Kegiatan" : "Tambah Kegiatan"}</h2>
    <form id="rukunEventForm" class="rukun-event-form">
      <label>Nama kegiatan<input name="title" required maxlength="120" value="${esc(item.title || "")}"></label>
      <label>Deskripsi<textarea name="description" rows="3">${esc(item.description || "")}</textarea></label>
      <label>Waktu mulai<input type="datetime-local" name="startAt" required value="${esc(localDate(item.startAt))}"></label>
      <label>Waktu selesai<input type="datetime-local" name="endAt" value="${esc(localDate(item.endAt))}"></label>
      <label>Lokasi<input name="location" maxlength="120" value="${esc(item.location || "")}"></label>
      <label>Ditujukan kepada<select name="audience">
        <option value="all" ${(!item.audience || item.audience === "all") ? "selected" : ""}>Seluruh warga</option>
        <option value="rt1" ${item.audience === "rt1" ? "selected" : ""}>RT 1</option>
        <option value="rt2" ${item.audience === "rt2" ? "selected" : ""}>RT 2</option>
        <option value="petugas" ${item.audience === "petugas" ? "selected" : ""}>Petugas</option>
        <option value="pengurus" ${item.audience === "pengurus" ? "selected" : ""}>Pengurus</option>
      </select></label>
      <label>Status<select name="status"><option value="upcoming" ${(!item.status || item.status === "upcoming") ? "selected" : ""}>Akan datang</option><option value="completed" ${item.status === "completed" ? "selected" : ""}>Selesai</option><option value="cancelled" ${item.status === "cancelled" ? "selected" : ""}>Dibatalkan</option></select></label>
      <div class="rukun-event-actions"><button type="button" class="btn btn-danger btn-small" data-event-close>Batal</button><button type="submit" class="btn-edit-pengurus">Save</button></div>
    </form></section>`;
  document.body.appendChild(overlay);
  overlay.querySelector("[data-event-close]").addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", event => { if (event.target === overlay) overlay.remove(); });
  overlay.querySelector("form").addEventListener("submit", async event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (values.endAt && new Date(values.endAt) < new Date(values.startAt)) return alert("Waktu selesai tidak boleh lebih awal dari waktu mulai.");
    const data = { title: values.title.trim(), description: values.description.trim(), startAt: new Date(values.startAt).toISOString(), endAt: values.endAt ? new Date(values.endAt).toISOString() : "", location: values.location.trim(), audience: values.audience, status: values.status, updatedAt: new Date().toISOString() };
    try {
      if (id) await update(ref(database, `events/${id}`), data);
      else { const newRef = push(ref(database, "events")); await set(newRef, { ...data, createdAt: new Date().toISOString(), createdBy: state.user?.uid || state.user?.id || "" }); }
      overlay.remove(); await loadFirebaseData(); renderPage("Kalender Kegiatan");
      if (typeof showRukunToast === "function") showRukunToast("Berhasil", "Kegiatan berhasil disimpan.", "success");
    } catch (error) { console.error(error); alert("Gagal menyimpan kegiatan. Periksa koneksi dan Firebase Security Rules."); }
  });
}

function installEventHandlers() {
  if (document.documentElement.dataset.rukunEventsReady) return;
  document.documentElement.dataset.rukunEventsReady = "1";
  document.addEventListener("click", async event => {
    const add = event.target.closest("[data-event-add]");
    if (add && state.user?.role === "admin") { openEventEditor(); return; }
    const edit = event.target.closest("[data-event-edit]");
    if (edit && state.user?.role === "admin") { openEventEditor(edit.dataset.eventEdit); return; }
    const del = event.target.closest("[data-event-delete]");
    if (del && state.user?.role === "admin") {
      if (!confirm("Hapus kegiatan ini?")) return;
      try { await remove(ref(database, `events/${del.dataset.eventDelete}`)); await loadFirebaseData(); renderPage("Kalender Kegiatan"); }
      catch (error) { console.error(error); alert("Gagal menghapus kegiatan. Periksa Firebase Security Rules."); }
    }
  });
}

function renderAdmin(page) {
  let html;

  switch (page) {
    case "Permintaan Akun":
      html = renderAccountRequests();
      break;

    case "Data Warga":
      html = renderResidents();
      break;

    case "Data Rumah":
      html = renderHouses();
      break;

    case "Akun Petugas":
      html = renderOfficers();
      break;

    case "Manajemen Pengurus":
      html = renderPengurusManagement();
      break;

    case "QR Rumah":
      html = renderQR();
      break;

    case "Monitoring Kunjungan":
      html = renderMonitoring();
      break;

    case "Rekap Jimpitan":
      html = renderRekap();
      break;

    case "Riwayat Verifikasi":
      html = renderVerificationHistory();
      break;

    case "Riwayat Jimpitan":
      html = renderJimpitanHistory();
      break;

    case "Kalender Kegiatan":
      html = renderEventsManagement();
      break;

    default:
      html = renderAdminDashboard();
      break;
  }

  return html;
}

    function withExportButton(html, page) {
  const excludedPages = [
    "Dashboard",
    "QR Rumah",
    "Permintaan Akun"
  ];

  if (excludedPages.includes(page)) {
    return html;
  }

  const exportButton = `
    <button
      type="button"
      class="btn-export-icon"
      data-export-page="${page}"
      title="Ekspor ke Excel"
      aria-label="Ekspor ke Excel"
    >
      <svg
        viewBox="0 0 24 24"
        width="21"
        height="21"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <path d="M14 2v6h6"/>
        <path d="M8 13l4 5m0-5l-4 5"/>
        <path d="M14 13h3m-3 5h3"/>
      </svg>
    </button>
  `;

  const shareButton = page === "Laporan Keuangan" ? `
  <button
    type="button"
    class="btn-export-icon"
    data-share-report
    title="Bagikan Laporan"
    aria-label="Bagikan Laporan"
  >
    <svg
      class="share-trigger-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="18" cy="5" r="3"/>
      <circle cx="6" cy="12" r="3"/>
      <circle cx="18" cy="19" r="3"/>
      <path d="m8.7 10.7 6.6-4.4M8.7 13.3l6.6 4.4"/>
    </svg>
  </button>
` : "";

  return html.replace(
    /(<div class="date-pill">[\s\S]*?<\/div>)/,
    `<div class="welcome-actions">
      ${exportButton}
      ${shareButton}
      $1
    </div>`
  );
}
  // =========================================================
  // ROLE PENGURUS JIMPITAN
  // =========================================================

  function renderPengurus(page) {
    if (page === "Data Warga") {
      return renderResidents(true, getPengurusWilayahTugas());
    }

    if (page === "Verifikasi Setoran") {
  // Ambil pembayaran yang belum diverifikasi
 const allowedRegions = getPengurusWilayahTugas();
  const pending = (state.db.payments || []).filter(
  payment =>
    isPendingManagerVerification(payment) &&
    allowedRegions.includes(normalizeRT(payment.wilayah))
  );

  // Kelompokkan pembayaran berdasarkan tanggal jimpitan
  const grouped = {};

  pending.forEach(payment => {
    const dateKey =
      payment.paymentDate ||
      payment.createdAt?.slice(0, 10) ||
      "Tanggal tidak diketahui";

    if (!grouped[dateKey]) {
      grouped[dateKey] = [];
    }

    grouped[dateKey].push(payment);
  });

  const dates = Object.keys(grouped).sort((a, b) =>
    b.localeCompare(a)
  );

  const rows = dates.map(dateKey => {
    const payments = grouped[dateKey];

    const total = payments.reduce(
      (sum, payment) =>
        sum + Number(payment.amount || 0),
      0
    );

    const details = payments.map(payment => `
      <div class="verification-detail-item">
        <div>
          <strong>${esc(payment.houseCode || "Rumah")}</strong>
          <small>
            ${esc(payment.officerName || "—")}
            · ${esc(payment.wilayah || "—")}
          </small>
        </div>

        <strong>${esc(rupiah(payment.amount))}</strong>
      </div>
    `).join("");

    return `
      <tr>
        <td>
          <strong>${esc(formatDate(dateKey + "T00:00:00"))}</strong>
        </td>

        <td>${payments.length} rumah</td>

        <td>
          <strong>${esc(rupiah(total))}</strong>
        </td>

        <td>
          ${statusPill("Menunggu Verifikasi", "warning")}
        </td>

        <td>
          <details class="verification-details">
            <summary>Lihat rincian</summary>
            <div class="verification-detail-list">
              ${details}
            </div>
          </details>
        </td>

        <td>
          <button
            type="button"
            class="btn btn-primary btn-small"
            data-confirm-day="${esc(dateKey)}"
          >
            Verifikasi Hari Ini
          </button>
        </td>
      </tr>
    `;
  }).join("");

  return shell(
    "Verifikasi Setoran",
    "Periksa dan verifikasi total setoran jimpitan berdasarkan tanggal.",
    `
      <div class="panel">
        <div class="section-head">
          <div>
            <h3>Verifikasi Jimpitan Harian</h3>
            <p class="panel-sub">
              Setoran dari seluruh rumah dikelompokkan berdasarkan tanggal.
            </p>
          </div>
          ${statusPill(`${dates.length} hari menunggu`)}
        </div>

        ${table(
          [
            "Tanggal",
            "Jumlah Rumah",
            "Total Jimpitan",
            "Status",
            "Rincian",
            "Aksi"
          ],
          rows,
          "Belum ada setoran yang menunggu verifikasi."
        )}
      </div>
    `
  );
}

    if (page === "Riwayat Jimpitan") {
      return renderJimpitanHistory();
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

   // Gunakan payments sebagai sumber utama transaksi jimpitan
const payments = state.db.payments || [];

// Transaksi yang sudah diverifikasi Pengurus
const verifiedPayments = payments.filter(payment =>
  payment.status === "terverifikasi" ||
  payment.managerConfirmed === true
);

// Transaksi yang masih menunggu verifikasi
const pendingPayments = payments.filter(payment =>
  payment.status === "tercatat" &&
  payment.managerConfirmed !== true
);

// Total pemasukan dari transaksi terverifikasi
const income = verifiedPayments.reduce(
  (sum, payment) => sum + Number(payment.amount || 0),
  0
);

// Total pengeluaran
const expense = (state.db.expenses || []).reduce(
  (sum, item) => sum + Number(item.amount || 0),
  0
);

// Jumlah transaksi menunggu verifikasi
const pending = pendingPayments.length;

    return shell(
    `Selamat datang, ${state.user?.name || "pengurus"}!`,
      "Kelola setoran dan pantau transparansi keuangan jimpitan.",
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
    const payments = state.db.payments || [];

    const verifiedPayments = payments
      .filter(payment =>
        payment.status === "terverifikasi" ||
        payment.managerConfirmed === true
      )
      .slice()
      .sort((a, b) => {
        const dateA = a.createdAt || a.paymentDate || "";
        const dateB = b.createdAt || b.paymentDate || "";
        return new Date(dateB) - new Date(dateA);
      });

    const totalIncome = verifiedPayments.reduce(
      (sum, payment) => sum + Number(payment.amount || 0),
      0
    );

    const rows = verifiedPayments.map(payment => `
      <tr>
        <td>
          ${esc(formatDateTime(
            payment.createdAt || payment.paymentDate
          ))}
        </td>
        <td>${esc(payment.officerName || "—")}</td>
        <td>${esc(rupiah(payment.amount))}</td>
        <td>${esc(payment.note || "—")}</td>
      </tr>
    `).join("");

    return shell(
      "Pemasukan",
      "Daftar uang jimpitan yang sudah diterima dan diverifikasi.",
      `
        <div class="stats-grid">
          ${stat("Total Pemasukan Terverifikasi", rupiah(totalIncome), "↗")}
          ${stat("Jumlah Transaksi", verifiedPayments.length, "▤")}
        </div>

        <div class="panel">
          <div class="section-head">
            <div>
              <h3>Riwayat Pemasukan Jimpitan</h3>
              <p class="panel-sub">
                Hanya transaksi yang sudah diverifikasi Pengurus.
              </p>
            </div>
          </div>

          ${table(
            ["Waktu", "Petugas", "Jumlah", "Keterangan"],
            rows,
            "Belum ada pemasukan yang terverifikasi."
          )}
        </div>
      `
    );
  }

  function renderExpenses() {
    const canManageExpense = state.user?.role === "pengurus";

    const rows = (state.db.expenses || []).map((item) => `
      <tr>
        <td>${esc(formatDateTime(item.createdAt))}</td>
        <td>${esc(item.description || "—")}</td>
        <td>${esc(rupiah(item.amount))}</td>
        ${canManageExpense ? `
          <td>
            <div class="table-actions">
              <button class="btn-edit-pengurus"
                data-edit="expense" data-id="${esc(item.id)}">✎ Edit</button>
              <button class="btn btn-danger btn-sm"
                data-delete="expense" data-id="${esc(item.id)}">🗑 Hapus</button>
            </div>
          </td>
        ` : ""}
      </tr>
    `).join("");

    return shell(
      "Pengeluaran",
      "Catat dan pantau penggunaan kas jimpitan.",
      `
        ${canManageExpense ? `
          <div class="toolbar">
            <button class="btn btn-primary" data-modal="expense">
              ＋ Tambah Pengeluaran
            </button>
          </div>
        ` : ""}

        <div class="panel">
          ${table(
            canManageExpense
              ? ["Waktu", "Keterangan", "Jumlah", "Aksi"]
              : ["Waktu", "Keterangan", "Jumlah"],
            rows,
            "Belum ada data pengeluaran."
          )}
        </div>
      `
    );
  }

  function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getFinanceDateKey(value) {
  if (!value) return "";

  // Jika sudah berbentuk YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    return String(value);
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return getLocalDateKey(date);
}

function getDailyFinanceData(dateKey = getLocalDateKey(), wilayahFilter = null) {
  const allowedRegions = getPengurusWilayahTugas();
  const selectedRegions = wilayahFilter
    ? [wilayahFilter]
    : (state.user?.role === "pengurus" ? allowedRegions : [...RT_TUGAS]);
  const payments = (state.db.payments || []).filter(payment => {
    const paymentDate = getFinanceDateKey(
      payment.paymentDate || payment.createdAt
    );

    return (
      paymentDate === dateKey &&
      selectedRegions.includes(normalizeRT(payment.wilayah)) &&
      (
        payment.status === "terverifikasi" ||
        payment.managerConfirmed === true
      )
    );
  });

  const expenses = (state.db.expenses || []).filter(item => {
    return getFinanceDateKey(item.createdAt) === dateKey;
  });

  const totalIncome = payments.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  const totalExpense = expenses.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  const officers = [
    ...new Set(
      payments
        .map(item => item.officerName)
        .filter(Boolean)
    )
  ];

  const managerIds = [
    ...new Set(
      payments
        .map(item => item.managerConfirmedBy)
        .filter(Boolean)
    )
  ];

  const managers = [
    ...new Set(
      payments
        .map(payment => {
          if (payment.managerConfirmedName) {
            return payment.managerConfirmedName;
          }

          const manager = [
            ...(state.db.pengurus || []),
            ...(state.db.users || [])
          ].find(user =>
            user.id === payment.managerConfirmedBy ||
            user.uid === payment.managerConfirmedBy
          );

          return manager?.name || "";
        })
        .filter(Boolean)
    )
  ];

  // Jika laporan dibuka oleh Pengurus yang sedang login
  if (!managers.length && state.user?.role === "pengurus") {
    managers.push(state.user.name);
  }

  const regionBreakdown = selectedRegions.map(region => {
    const regionPayments = payments.filter(payment => normalizeRT(payment.wilayah) === region);
    return {
      wilayah: region,
      payments: regionPayments,
      totalIncome: regionPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
      officers: [...new Set(regionPayments.map(payment => payment.officerName).filter(Boolean))]
    };
  });

  const officerSignatures = selectedRegions.map(region => ({
    wilayah: region,
    label: `Petugas ${region}`,
    names: [...new Set(payments.filter(payment => normalizeRT(payment.wilayah) === region).map(payment => payment.officerName).filter(Boolean))]
  }));

  return {
    dateKey,
    payments,
    expenses,
    regionBreakdown,
    officerSignatures,
    selectedRegions,
    totalIncome,
    totalExpense,
    balance: totalIncome - totalExpense,
    officers,
    managers,
    managerIds
  };
}

  function renderFinanceReport() {
    const report = getDailyFinanceData();

    const regionCards = (report.regionBreakdown || []).map(region =>
      stat(
        `Pemasukan ${region.wilayah}`,
        esc(rupiah(region.totalIncome)),
        `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0f766e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>`, 
        `${region.payments.length} transaksi terverifikasi`
      )
    ).join("");

    return shell(
      "Laporan Keuangan",
      "Laporan pemasukan dan pengeluaran kas jimpitan harian.",
      `
        ${regionCards ? `<div class="stats-grid">${regionCards}</div>` : ""}
        <div class="panel">
          <div class="section-head">
            <div>
              <h3>Rekap per RT</h3>
              <p class="panel-sub">Rincian pemasukan dikelompokkan berdasarkan RT.</p>
            </div>
          </div>
          ${table(
            ["RT", "Jumlah Transaksi", "Total Pemasukan"],
            (report.regionBreakdown || []).map(region => `
              <tr>
                <td>${esc(region.wilayah)}</td>
                <td>${region.payments.length}</td>
                <td><strong>${esc(rupiah(region.totalIncome))}</strong></td>
              </tr>
            `).join(""),
            "Belum ada pemasukan terverifikasi untuk wilayah tugas."
          )}
        </div>
        <div class="stats-grid">
          ${stat("Pemasukan Hari Ini", rupiah(report.totalIncome), "↗")}
          ${stat("Pengeluaran Hari Ini", rupiah(report.totalExpense), "↘")}
          ${stat("Saldo Bersih Hari Ini", rupiah(report.balance), "◈")}
        </div>

        <div class="panel">
          <div class="section-head">
            <div>
              <h3>Bagikan Laporan Harian</h3>
              <p class="panel-sub">
                Laporan transaksi tanggal
                ${esc(formatDate(report.dateKey + "T00:00:00"))}.
              </p>
            </div>
          </div>

          <div class="info-banner">
            Laporan hanya memuat transaksi yang sudah diverifikasi
            dan pengeluaran pada tanggal hari ini.
          </div>
        </div>
      `
    );
  }

  // GANTI dengan alamat aplikasi RUKUN yang sebenarnya
  const APP_SHARE_URL = "https://fajarleo.github.io/rukun-jimpitan/index.html";

  let pendingDailyReportFile = null;

  
function buildDailyReportHTML(report) {
  const dateLabel = formatDate(
    report.dateKey + "T00:00:00"
  );

  const officerNames = report.officers.length
    ? report.officers.map(name => esc(name)).join(", ")
    : "—";

  const managerNames = report.managers.length
    ? report.managers.map(name => esc(name)).join(", ")
    : "—";

  const expenseRows = report.expenses.map(item => `
    <tr>
      <td style="padding:10px;border:1px solid #cbd5e1">
        ${esc(item.description || "—")}
      </td>
      <td style="
        padding:10px;
        border:1px solid #cbd5e1;
        text-align:right;
      ">
        ${esc(rupiah(item.amount))}
      </td>
    </tr>
  `).join("");

  return `
    <div style="
      width:794px;
      box-sizing:border-box;
      padding:48px;
      background:#ffffff;
      color:#1e293b;
      font-family:Arial,sans-serif;
      font-size:14px;
    ">

      <!-- HEADER LAPORAN -->
      <div style="
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:15px;
        border-bottom:3px solid #0f766e;
        padding-bottom:20px;
        margin-bottom:25px;
      ">

        <!-- LOGO RUKUN -->
        <div style="
          width:85px;
          height:85px;
          display:flex;
          align-items:center;
          justify-content:center;
        ">
          <img
            src="${new URL("logo.png", document.baseURI).href}"
            alt="Logo RUKUN"
            style="
              max-width:80px;
              max-height:80px;
              object-fit:contain;
            "
          >
        </div>

        <!-- JUDUL -->
        <div style="
          flex:1;
          text-align:center;
        ">
          <h1 style="
            margin:0;
            color:#0f766e;
            font-size:25px;
            letter-spacing:1.5px;
          ">
            e-JIMPITAN NOSARI
          </h1>

          <p style="
            margin:8px 0 0;
            color:#64748b;
            font-size:12px;
          ">
            DAILY REPORT
          </p>
        </div>

        <!-- LOGO KARANG TARUNA -->
        <div style="
          width:85px;
          height:85px;
          display:flex;
          align-items:center;
          justify-content:center;
        ">
          <img
            src="${new URL("karta.png", document.baseURI).href}"
            alt="Logo Karang Taruna"
            style="
              max-width:80px;
              max-height:80px;
              object-fit:contain;
            "
          >
        </div>

      </div>

      <!-- TANGGAL LAPORAN -->
      <div style="margin-bottom:25px">
        <strong>Tanggal Laporan:</strong>
        ${esc(dateLabel)}
      </div>

      <!-- RINCIAN PEMASUKAN PER WILAYAH -->
      <h3 style="color:#0f766e">Rincian Pemasukan per Wilayah</h3>
      <table style="width:100%;border-collapse:collapse;margin-bottom:25px">
        <thead><tr style="background:#f1f5f9">
          <th style="padding:10px;border:1px solid #cbd5e1;text-align:left">Wilayah</th>
          <th style="padding:10px;border:1px solid #cbd5e1;text-align:center">Transaksi</th>
          <th style="padding:10px;border:1px solid #cbd5e1;text-align:right">Total</th>
        </tr></thead>
        <tbody>
          ${(report.regionBreakdown || []).map(region => `
            <tr>
              <td style="padding:10px;border:1px solid #cbd5e1">${esc(region.wilayah)}</td>
              <td style="padding:10px;border:1px solid #cbd5e1;text-align:center">${region.payments.length}</td>
              <td style="padding:10px;border:1px solid #cbd5e1;text-align:right">${esc(rupiah(region.totalIncome))}</td>
            </tr>
          `).join("")}
          <tr style="background:#ecfdf5;font-weight:bold">
            <td colspan="2" style="padding:10px;border:1px solid #cbd5e1">TOTAL GABUNGAN</td>
            <td style="padding:10px;border:1px solid #cbd5e1;text-align:right">${esc(rupiah(report.totalIncome))}</td>
          </tr>
        </tbody>
      </table>

      <!-- RINGKASAN KEUANGAN -->
      <h3 style="color:#0f766e">
        Ringkasan Keuangan
      </h3>

      <table style="
        width:100%;
        border-collapse:collapse;
        margin-bottom:25px;
      ">
        <tr>
          <td style="
            padding:12px;
            border:1px solid #cbd5e1;
          ">
            Total Pemasukan Terverifikasi
          </td>

          <td style="
            padding:12px;
            border:1px solid #cbd5e1;
            text-align:right;
            font-weight:bold;
          ">
            ${esc(rupiah(report.totalIncome))}
          </td>
        </tr>

        <tr>
          <td style="
            padding:12px;
            border:1px solid #cbd5e1;
          ">
            Total Pengeluaran
          </td>

          <td style="
            padding:12px;
            border:1px solid #cbd5e1;
            text-align:right;
            font-weight:bold;
          ">
            ${esc(rupiah(report.totalExpense))}
          </td>
        </tr>

        <tr style="background:#ecfdf5">
          <td style="
            padding:14px;
            border:1px solid #cbd5e1;
            font-weight:bold;
          ">
            SALDO BERSIH HARIAN
          </td>

          <td style="
            padding:14px;
            border:1px solid #cbd5e1;
            text-align:right;
            font-weight:bold;
            color:#0f766e;
          ">
            ${esc(rupiah(report.balance))}
          </td>
        </tr>
      </table>

      <!-- RINCIAN PENGELUARAN -->
      <h3 style="color:#0f766e">
        Rincian Pengeluaran
      </h3>

      <table style="
        width:100%;
        border-collapse:collapse;
        margin-bottom:25px;
      ">
        <thead>
          <tr style="background:#f1f5f9">
            <th style="
              padding:10px;
              border:1px solid #cbd5e1;
              text-align:left;
            ">
              Keterangan
            </th>

            <th style="
              padding:10px;
              border:1px solid #cbd5e1;
              text-align:right;
            ">
              Jumlah
            </th>
          </tr>
        </thead>

        <tbody>
          ${expenseRows || `
            <tr>
              <td colspan="2" style="
                padding:12px;
                border:1px solid #cbd5e1;
                text-align:center;
              ">
                Tidak ada pengeluaran hari ini.
              </td>
            </tr>
          `}
        </tbody>
      </table>

      <!-- PARAF DAN PENGESAHAN -->
      <div style="
        display:flex;
        justify-content:space-between;
        align-items:flex-start;
        gap:40px;
        margin-top:65px;
        text-align:center;
      ">

        <!-- TANDA TANGAN PETUGAS PER WILAYAH -->
        ${(report.officerSignatures || []).map(signature => `
          <div style="flex:1;min-width:0">
            <strong>${esc(signature.label)}</strong>
            <div style="height:85px;display:flex;justify-content:center;align-items:center">
              <svg width="150" height="65" viewBox="0 0 170 65" xmlns="http://www.w3.org/2000/svg">
                <path d="M8 40 C18 10 25 18 28 42 C35 55 45 8 52 25 C58 42 60 50 70 32 C78 12 86 14 84 40 C95 55 103 18 112 27 C120 40 126 48 138 27 C146 12 153 19 162 12" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M20 52 Q85 59 150 48" fill="none" stroke="#0f766e" stroke-width="1.5"/>
              </svg>
            </div>
            <div style="border-top:1px solid #64748b;padding-top:8px;font-weight:bold">
              ${signature.names.map(name => esc(name)).join(", ") || "Petugas " + esc(signature.wilayah)}
            </div>
          </div>
        `).join("")}

        <!-- BENDAHARA -->
        <div style="flex:1;min-width:0">
          <strong>Bendahara Jimpitan</strong>

          <div style="
            height:85px;
            display:flex;
            justify-content:center;
            align-items:center;
          ">
            <svg
              width="170"
              height="65"
              viewBox="0 0 170 65"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M8 44
                  C25 8 30 53 48 30
                  S67 18 61 43
                  C76 12 88 12 82 44
                  C97 30 103 20 108 35
                  C120 53 130 17 144 27
                  C151 32 155 35 162 20"
                fill="none"
                stroke="#0f766e"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />

              <path
                d="M25 51 Q85 58 151 47"
                fill="none"
                stroke="#0f766e"
                stroke-width="1.5"
              />
            </svg>
          </div>

          <div style="
            border-top:1px solid #64748b;
            padding-top:8px;
            font-weight:bold;
          ">
            ${managerNames}
          </div>
        </div>

      </div>

      <!-- FOOTER -->
      <div style="
        margin-top:45px;
        padding-top:12px;
        border-top:1px solid #e2e8f0;
        text-align:center;
        color:#64748b;
        font-size:11px;
      ">
        Laporan dibuat melalui sistem e-Jimpitan Nosari.
      </div>

    </div>
  `;
}

  async function createDailyReportFile(format) {
    const report = getDailyFinanceData();

    if (!report.payments.length && !report.expenses.length) {
      showRukunToast(
        "Data laporan kosong",
        "Belum ada transaksi hari ini yang dapat dilaporkan.",
        "warning"
      );
      return null;
    }

    if (!["pdf", "jpeg"].includes(format)) {
      throw new Error("Format laporan tidak dikenal.");
    }

    if (typeof html2canvas === "undefined") {
      throw new Error("Library html2canvas belum dimuat.");
    }

    const reportElement = document.createElement("div");
    reportElement.innerHTML = buildDailyReportHTML(report);
    reportElement.style.position = "fixed";
    reportElement.style.left = "-10000px";
    reportElement.style.top = "0";
    reportElement.style.zIndex = "-1";
    reportElement.style.width = "794px";

    document.body.appendChild(reportElement);

    try {
      // Tunggu logo RUKUN dan logo organisasi selesai dimuat.
      const reportImages = Array.from(reportElement.querySelectorAll("img"));
      await Promise.all(reportImages.map(async (img) => {
        if (img.complete && img.naturalWidth > 0) return;

        try {
          if (typeof img.decode === "function") {
            await img.decode();
            return;
          }
        } catch (_) {}

        await new Promise(resolve => {
          const finish = () => resolve();
          img.addEventListener("load", finish, { once: true });
          img.addEventListener("error", finish, { once: true });
          // Jangan biarkan proses ekspor menggantung jika gambar gagal dimuat.
          setTimeout(finish, 5000);
        });
      }));

      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      const canvas = await html2canvas(
        reportElement.firstElementChild,
        {
          scale: 2,
          backgroundColor: "#ffffff",
          useCORS: true,
          allowTaint: false,
          logging: false
        }
      );

      const filename = `Laporan-Keuangan-${report.dateKey}`;

      if (format === "jpeg") {
        const blob = await new Promise(resolve => {
          canvas.toBlob(resolve, "image/jpeg", 0.95);
        });

        if (!blob) throw new Error("Gagal membuat gambar JPEG.");

        return new File([blob], `${filename}.jpg`, { type: "image/jpeg" });
      }

      const jsPDF = window.jspdf?.jsPDF;
      if (!jsPDF) throw new Error("Library jsPDF belum dimuat.");

      const pdf = new jsPDF("p", "mm", "a4");
      const pageWidth = 210;
      const pageHeight = 297;
      const imageData = canvas.toDataURL("image/jpeg", 0.95);
      const imageHeight = canvas.height * pageWidth / canvas.width;

      let remainingHeight = imageHeight;
      let position = 0;

      pdf.addImage(imageData, "JPEG", 0, position, pageWidth, imageHeight);
      remainingHeight -= pageHeight;

      while (remainingHeight > 0) {
        position = remainingHeight - imageHeight;
        pdf.addPage();
        pdf.addImage(imageData, "JPEG", 0, position, pageWidth, imageHeight);
        remainingHeight -= pageHeight;
      }

      return new File(
        [pdf.output("blob")],
        `${filename}.pdf`,
        { type: "application/pdf" }
      );
    } finally {
      reportElement.remove();
    }
  }

  function downloadDailyReportFile(file) {
    if (!file) return;

    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // =====================================================
  // BERBAGI LAPORAN KE APLIKASI LAIN
  // =====================================================
  async function sendDailyReport(destination) {
  const file = pendingDailyReportFile;

  if (!file) {
    showRukunToast(
      "File belum tersedia",
      "Silakan buat laporan PDF atau JPEG terlebih dahulu.",
      "warning"
    );
    return;
  }

  const dateKey = getLocalDateKey();

  const message =
    `Laporan Keuangan Harian e-Jimpitan Nosari\n` +
    `Tanggal: ${formatDate(dateKey + "T00:00:00")}`;

  try {
    // WHATSAPP / BAGIKAN LAINNYA
    // Membuka menu berbagi perangkat, bukan link WhatsApp.
    if (
      destination === "whatsapp" ||
      destination === "other"
    ) {
      if (
        navigator.share &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: "Laporan Keuangan e-Jimpitan Nosari",
          text: message,
          files: [file]
        });

        return;
      }

      downloadDailyReportFile(file);

      showRukunToast(
        "Laporan diunduh",
        "Browser belum mendukung berbagi file langsung. Silakan lampirkan file secara manual.",
        "warning"
      );

      return;
    }

    // TELEGRAM
    if (destination === "telegram") {
      downloadDailyReportFile(file);

      showRukunToast(
        "Laporan diunduh",
        "Silakan lampirkan file laporan secara manual di Telegram.",
        "success"
      );

      return;
    }

    // EMAIL
    if (destination === "email") {
      downloadDailyReportFile(file);

      const subject = encodeURIComponent(
        `Laporan Keuangan e-Jimpitan Nosari - ${dateKey}`
      );

      window.location.href =
        `mailto:?subject=${subject}&body=${encodeURIComponent(message + "\n\nSilakan lampirkan file laporan yang telah diunduh.")}`;

      return;
    }

  } catch (error) {
    if (error.name === "AbortError") return;

    console.error("Gagal berbagi laporan:", error);

    showRukunToast(
      "Gagal berbagi laporan",
      error.message || "Silakan coba kembali.",
      "error"
    );
  }
}

  // =========================================================
  // ROLE PETUGAS JIMPITAN
  // =========================================================
  function renderPetugas(page) {
    if (page === "Data Warga") {
      return renderResidents(true, getPetugasRT() ? [getPetugasRT()] : []);
    }

    if (page === "Scan QR") {
      // Setiap membuka halaman scan, wajib melakukan validasi QR baru.
      pendingJimpitan = null;
      return shell(
        "Scan QR Rumah",
        "Pindai QR rumah sesuai wilayah tugas kamu.",
        `
          <div class="stats-grid">
            ${stat("Wilayah Tugas", esc(getPetugasRT() || "Belum diatur"), "⌂")}
            ${stat("Tanggal", formatDate(), "◷")}
          </div>

          <section class="panel">
            <div class="section-head">
              <h3>Pemindai QR Rumah</h3>
              ${statusPill(getPetugasRT() || "Wilayah belum diatur", "info")}
            </div>

            <p class="panel-sub">
              Arahkan kamera ke QR yang terpasang pada rumah.
              Pastikan rumah berada di wilayah tugas kamu.
            </p>

            <div class="rukun-qr-camera-wrap">
              <div id="qr-reader"></div>
              <button
                class="rukun-qr-torch"
                id="toggleQrTorch"
                type="button"
                disabled
                aria-label="Nyalakan flash kamera"
                aria-pressed="false"
                title="Flash kamera"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 2h8l-1 8H9L8 2Z" />
                  <path d="m9 10-2 11h10l-2-11" />
                  <path d="M10 14h4" />
                </svg>
              </button>
            </div>

            <div id="scanMessage" class="info-banner">
              Tekan tombol Mulai Scan untuk mengaktifkan kamera.
            </div>

            <div class="toolbar">
              <button class="btn btn-primary" id="startScan">
                Start Scan
              </button>
              <button class="btn btn-primary" id="stopScan" disabled>
                Stop Scan
              </button>
            </div>
          </section>

          <!-- FORM PENCATATAN JIMPITAN -->
          <section class="panel" id="jimpitanForm" hidden>
            <div class="section-head">
              <h3>Pencatatan Nominal Jimpitan</h3>
              ${statusPill("QR Berhasil Dipindai", "success")}
            </div>

            <p class="panel-sub">
              Masukkan nominal uang yang diterima dari rumah ini.
            </p>

            <div class="info-banner success" style="margin-bottom:18px">
              <strong>Nama Pemilik Rumah</strong>
              <div id="jimpitanHouseInfo">-</div>
            </div>

            <div class="form-group">
              <input
                type="text"
                id="jimpitanAmount"
                class="field-control"
                placeholder="Contoh: 2000, 0, atau -"
                inputmode="numeric"
                autocomplete="off"
                required
              >
              <small class="field-hint">
                Isi nominal yang diterima. Jika tidak ada jimpitan, masukkan 0 atau tanda -.
              </small>
            </div>

            <div class="form-group">
              <textarea
                id="jimpitanNote"
                class="field-control"
                rows="3"
                maxlength="500"
                placeholder="Contoh: Jimpitan diterima dari warga."
              ></textarea>
              <small class="field-hint">
                Keterangan.
              </small>
            </div>

            <div class="toolbar" style="margin-top:20px">
              <button
                type="button"
                class="btn btn-primary"
                id="saveJimpitan"
              >
                Simpan Setoran
              </button>

              <button
                type="button"
                class="btn btn-primary btn-secondary"
                id="cancelJimpitan"
              >
                Batal
              </button>
            </div>
          </section>
        `
      );
    }

    if (page === "Riwayat Jimpitan") {
      return renderJimpitanHistory();
    }

    if (page === "Riwayat Kunjungan") {
      const rows = state.db.visits.map((visit) => `
        <tr>
          <td>${esc(formatDate(visit.visitDate))}</td>
          <td>${esc(getHouse(visit.houseId)?.code || "—")}</td>
          <td>${esc(rupiah(visit.amount))}</td>
          <td>${esc(visit.note || "—")}</td>
          <td>
            <div class="visit-action">
              <button
                type="button"
                class="btn-edit-visit"
                data-edit-visit="${esc(visit.id)}"
              >
                ✎ Edit
              </button>

              <button
                type="button"
                class="btn-delete-visit"
                data-delete-visit="${esc(visit.id)}"
              >
                🗑 Hapus
              </button>
            </div>
          </td>
        </tr>
      `).join("");

      return shell(
        page,
        "Kelola riwayat kunjungan dan pencatatan jimpitan.",
        `
          <div class="panel">
            ${table(
              ["Tanggal", "Rumah", "Jumlah", "Keterangan", "Aksi"],
              rows
            )}
          </div>
        `
      );
    }

    if (page === "Setoran") {
      const officerId = String(state.user?.uid || state.user?.id || "");
      const officerPayments = (state.db.payments || []).filter(payment =>
        String(payment.officerId || "") === officerId
      );
      const pendingByDate = {};
      officerPayments.filter(payment =>
        payment.officerSubmitted !== true && payment.managerConfirmed !== true &&
        !["terverifikasi", "verified", "ditolak", "dibatalkan"].includes(String(payment.status || "").toLowerCase())
      ).forEach(payment => {
        const dateKey = String(payment.paymentDate || payment.createdAt?.slice(0, 10) || "Tanggal tidak diketahui");
        (pendingByDate[dateKey] ||= []).push(payment);
      });
      const pendingDates = Object.keys(pendingByDate).sort((a, b) => b.localeCompare(a));
      const pendingSections = pendingDates.map(dateKey => {
        const payments = pendingByDate[dateKey];
        const total = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
        const rows = payments.map((payment, index) => `
          <tr><td>${index + 1}</td><td>${esc(payment.houseCode || getHouse(payment.houseId)?.code || "—")}</td><td>${esc(formatDateTime(payment.createdAt))}</td><td>${esc(payment.note || "—")}</td><td><strong>${esc(rupiah(payment.amount))}</strong></td></tr>
        `).join("");
        return `
          <div class="panel">
            <div class="section-head">
              <div><h3>Jimpitan tanggal ${esc(dateKey === "Tanggal tidak diketahui" ? dateKey : formatDate(dateKey + "T00:00:00"))}</h3><p class="panel-sub">${payments.length} transaksi belum disetorkan</p></div>
              ${statusPill("Belum disetorkan", "warning")}
            </div>
            ${table(["No", "Rumah", "Waktu Scan", "Keterangan", "Jumlah"], rows)}
            <div class="toolbar" style="justify-content:flex-end;margin-top:18px">
              <strong style="margin-right:auto">Total: ${esc(rupiah(total))}</strong>
              <button type="button" class="btn btn-primary" data-submit-daily-deposit="${esc(dateKey)}">Setorkan ${esc(rupiah(total))}</button>
            </div>
          </div>
        `;
      }).join("");

      const history = officerPayments.filter(payment =>
        payment.officerSubmitted === true || payment.managerConfirmed === true ||
        ["terverifikasi", "verified"].includes(String(payment.status || "").toLowerCase())
      ).sort((a, b) => String(b.paymentDate || b.createdAt || "").localeCompare(String(a.paymentDate || a.createdAt || "")));
      const historyRows = history.map(payment => `
        <tr><td>${esc(formatDate(payment.paymentDate || payment.createdAt?.slice(0, 10)))}</td><td>${esc(payment.houseCode || "—")}</td><td>${esc(rupiah(payment.amount))}</td><td>${statusPill(payment.managerConfirmed === true || payment.status === "terverifikasi" ? "Diterima Pengurus" : "Menunggu verifikasi", payment.managerConfirmed === true || payment.status === "terverifikasi" ? "success" : "warning")}</td></tr>
      `).join("");

      return shell(
        "Setoran",
        "Semua jimpitan yang belum disetorkan tetap tersedia, termasuk hasil scan hari sebelumnya.",
        `
          <div class="stats-grid">
            ${stat("Tanggal", formatDate(), "◷")}
            ${stat("Belum Disetorkan", pendingDates.reduce((sum, date) => sum + pendingByDate[date].length, 0), "⌂")}
            ${stat("Total Belum Disetorkan", rupiah(pendingDates.reduce((sum, date) => sum + pendingByDate[date].reduce((a, p) => a + Number(p.amount || 0), 0), 0)), "Rp")}
          </div>
          ${pendingSections || `<div class="panel"><div class="section-head"><h3>Setoran Jimpitan</h3><span class="status-pill">Tidak ada setoran tertunda</span></div><div class="empty-state">Belum ada jimpitan yang menunggu untuk disetorkan.</div><p class="panel-sub">Setelah melakukan scan QR dan menyimpan pencatatan, tombol Setorkan akan muncul sesuai tanggal jimpitan.</p></div>`}
          <div class="panel"><h3>Riwayat Setoran</h3>${table(["Tanggal Jimpitan", "Rumah", "Jumlah", "Status"], historyRows, "Belum ada riwayat setoran.")}</div>
        `
      );
    }

    const ownVisits = state.db.visits.filter(
      (visit) => visit.officerId === state.user.uid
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
          <button class="btn btn-primary" data-page="Setoran">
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
    if (page === "Riwayat Jimpitan") {
      return renderJimpitanHistory();
    }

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
  const DAILY_JIMPITAN = 500;

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;

  const totalDays = new Date(year, month, 0).getDate();
  const obligation = totalDays * DAILY_JIMPITAN;

  const myHouseId = state.user.houseId || "";

  // PEMBAYARAN RUMAH BULAN INI
  const myPayments = state.db.payments
    .filter(payment => {
      const paymentDate = String(payment.paymentDate || "");

      return (
        myHouseId &&
        payment.houseId === myHouseId &&
        paymentDate.startsWith(monthKey)
      );
    })
    .sort((a, b) =>
      String(b.paymentDate || "").localeCompare(
        String(a.paymentDate || "")
      )
    );

  const totalPaid = myPayments.reduce(
    (sum, payment) => sum + Number(payment.amount || 0),
    0
  );

  const difference = totalPaid - obligation;

  const status =
    difference < 0 ? "Kurang Bayar" :
    difference > 0 ? "Lebih Bayar" :
    "Lunas";

  const statusClass =
    difference < 0 ? "warning" : "success";

  const differenceLabel =
    difference < 0 ? "Kurang Bayar" :
    difference > 0 ? "Lebih Bayar" :
    "Status Pembayaran";

  // FORMAT TANGGAL
  const formatPaymentDate = date => {
    if (!date) return "-";

    const parts = String(date).split("-");
    if (parts.length !== 3) return date;

    return new Date(
      Number(parts[0]),
      Number(parts[1]) - 1,
      Number(parts[2])
    ).toLocaleDateString("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric"
    });
  };

  // RIWAYAT PEMBAYARAN
  const paymentRows = myPayments.length
    ? myPayments.map((payment, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>${esc(formatPaymentDate(payment.paymentDate))}</td>
          <td><strong>${rupiah(Number(payment.amount || 0))}</strong></td>
          <td>${esc(payment.officerName || "-")}</td>
          <td>${esc(payment.note || "-")}</td>
        </tr>
      `).join("")
    : `
        <tr>
          <td colspan="5" class="empty-state">
            Belum ada pembayaran jimpitan bulan ini.
          </td>
        </tr>
      `;

  // KEUANGAN KAMPUNG
  // Pemasukan kas jimpitan bersumber dari pembayaran QR yang
  // sudah diverifikasi Pengurus, bukan dari data penyerahan uang lama.
  const verifiedJimpitanPayments = (state.db.payments || []).filter(payment =>
    payment.managerConfirmed === true ||
    String(payment.status || "").toLowerCase().trim() === "terverifikasi"
  );

  const income = verifiedJimpitanPayments.reduce(
    (sum, payment) => sum + Number(payment.amount || 0),
    0
  );

  // Pengeluaran tetap menggunakan data pengeluaran yang tersimpan.
  const expense = (state.db.expenses || []).reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  // STATUS PEMBAYARAN
  let paymentStatusHTML = "";

  if (!myHouseId) {
    paymentStatusHTML = `
      <div class="alert alert-warning">
        Akun kamu belum terhubung dengan data rumah.
        Silakan hubungi Admin RUKUN.
      </div>
    `;
  } else {
    paymentStatusHTML = `
      <section class="warga-payment-section">
        <div class="warga-section-heading">
          <div>
            <h3>Status Pembayaran Jimpitan</h3>
            <p>Ringkasan pembayaran rumah kamu bulan ini.</p>
          </div>

                   <div class="warga-month-actions">
            <button
              type="button"
              class="btn-export-icon"
              data-open-info-tagihan
              title="Informasi tagihan"
              aria-label="Informasi tagihan"
            >
              <svg
                viewBox="0 0 24 24"
                width="21"
                height="21"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="12" cy="12" r="9"/>
                <path d="M12 11v5"/>
                <path d="M12 8h.01"/>
              </svg>
            </button>

            <span class="warga-month-label">
              ${esc(now.toLocaleDateString("id-ID", {
                month: "long",
                year: "numeric"
              }))}
            </span>
          </div>
        </div> 
        
        <!-- KARTU PEMBAYARAN -->
        <div class="warga-payment-grid">
          <article class="warga-payment-card">
            <div class="warga-payment-card-top">
              <span>Kewajiban Bulan Ini</span>
              <span class="warga-payment-icon">◈</span>
            </div>

            <div class="warga-payment-value">
              ${rupiah(obligation)}
            </div>
          </article>

          <article class="warga-payment-card">
            <div class="warga-payment-card-top">
              <span>Total Sudah Dibayar</span>
              <span class="warga-payment-icon">↗</span>
            </div>

            <div class="warga-payment-value">
              ${rupiah(totalPaid)}
            </div>
          </article>

          <div class="warga-payment-card-wrapper">

            <article class="warga-payment-card">
              <div class="warga-payment-card-top">
                <span>${differenceLabel}</span>
              </div>

              <div class="warga-payment-value">
                ${rupiah(Math.abs(difference))}
              </div>

              <span class="warga-payment-status ${statusClass}">
                ${status}
              </span>
            </article>
          </div>

        </div>

        <!-- POP-UP INFORMASI TAGIHAN -->
        <div
          class="rukun-info-overlay"
          id="infoTagihanPanel"
          hidden
        >
          <div
            class="rukun-info-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="infoTagihanTitle"
          >

            <div class="rukun-info-header">
              <div>
                <span class="rukun-info-heading-icon">ⓘ</span>
                <h3 id="infoTagihanTitle">Informasi Tagihan</h3>
              </div>

              <button
                type="button"
                class="rukun-info-close"
                data-close-info-tagihan
                aria-label="Tutup"
              >
                &times;
              </button>
            </div>

            <p class="rukun-info-description">
              Rincian kewajiban dan pembayaran jimpitan bulan ini.
            </p>

            <div class="rukun-info-status">
              <span>Status pembayaran</span>
              <span class="status-pill ${statusClass}">
                ${status}
              </span>
            </div>

            <div class="rukun-info-list">

              <div class="rukun-info-row">
                <span>Tarif jimpitan</span>
                <strong>${rupiah(DAILY_JIMPITAN)} / hari</strong>
              </div>

              <div class="rukun-info-row">
                <span>Jumlah hari bulan ini</span>
                <strong>${totalDays} hari</strong>
              </div>

              <div class="rukun-info-row">
                <span>Kewajiban pembayaran</span>
                <strong>${rupiah(obligation)}</strong>
              </div>

              <div class="rukun-info-row">
                <span>Total pembayaran</span>
                <strong>${rupiah(totalPaid)}</strong>
              </div>

              <div class="rukun-info-row">
                <span>Jumlah transaksi</span>
                <strong>${myPayments.length} transaksi</strong>
              </div>

              <div class="rukun-info-row">
                <span>${differenceLabel}</span>
                <strong>${rupiah(Math.abs(difference))}</strong>
              </div>

            </div>

            <div class="rukun-info-footer">
              <button
                type="button"
                class="btn btn-primary"
                data-close-info-tagihan
              >
                Mengerti
              </button>
            </div>

          </div>
        </div>

        <!-- RIWAYAT PEMBAYARAN -->
        <div class="panel warga-payment-history">

          <div class="section-head">
            <h3>Riwayat Pembayaran Bulan Ini</h3>
            ${statusPill(`${myPayments.length} transaksi`)}
          </div>

          <div class="table-responsive">
            ${table(
              ["No", "Tanggal", "Nominal", "Petugas", "Keterangan"],
              paymentRows
            )}
          </div>

          <div class="warga-payment-total">
            <strong>Total Pembayaran</strong>
            <strong>${rupiah(totalPaid)}</strong>
          </div>

        </div>

      </section>
    `;
  }

  return shell(
    "Informasi Keuangan",
    "Ringkasan kas dan pembayaran jimpitan rumah kamu.",
    `
      <div class="stats-grid">
        ${stat("Total Pemasukan Kas Jimpitan", rupiah(income), "↗")}
        ${stat("Total Pengeluaran", rupiah(expense), "↘")}
        ${stat("Saldo Kas Jimpitan", rupiah(income - expense), "◈")}
      </div>

      ${paymentStatusHTML}
    `
  );
}

  document.addEventListener("click", event => {
    const openButton = event.target.closest(
      "[data-open-info-tagihan]"
    );

    const closeButton = event.target.closest(
      "[data-close-info-tagihan]"
    );

    const overlay = document.getElementById("infoTagihanPanel");

    if (openButton && overlay) {
      overlay.hidden = false;
      return;
    }

    if (closeButton && overlay) {
      overlay.hidden = true;
      return;
    }

    if (overlay && event.target === overlay) {
      overlay.hidden = true;
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      const overlay = document.getElementById("infoTagihanPanel");

      if (overlay) {
        overlay.hidden = true;
      }
    }
  });

    return shell(
      `Halo, ${state.user?.name || "warga"}!`,
      "Informasi kunjungan dan ringkasan kas Jimpitan.",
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
          <button class="btn btn-primary" data-page="Keuangan">
            Lihat Keuangan
          </button>
        </div>
      `
    );
  }

let qrScanner = null;
let scanProcessing = false;
let qrTorchEnabled = false;
let pendingJimpitan = null;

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

  if (!getPetugasRT()) {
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
    qrTorchEnabled = false;
    const torchButton = $("toggleQrTorch");
    if (torchButton) {
      torchButton.disabled = false;
      torchButton.setAttribute("aria-pressed", "false");
      torchButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2h8l-1 8H9L8 2Z"/><path d="m9 10-2 11h10l-2-11"/><path d="M10 14h4"/></svg>`;
    }

    setScanMessage("Kamera aktif. Arahkan ke QR rumah. Gunakan tombol Flash jika tempat gelap.");
  } catch (error) {
    console.error("Kamera QR gagal:", error);

    setScanMessage(
      "Kamera tidak dapat diaktifkan. Izinkan akses kamera pada browser.",
      "error"
    );
  }
}

async function toggleQrTorch() {
  if (!qrScanner || !qrScanner.isScanning) return;
  const button = $("toggleQrTorch");
  try {
    const capabilities = typeof qrScanner.getRunningTrackCapabilities === "function"
      ? qrScanner.getRunningTrackCapabilities()
      : null;
    if (!capabilities || !("torch" in capabilities)) {
      showRukunToast("Flash tidak tersedia", "Perangkat atau browser ini tidak mendukung kontrol senter dari kamera.", "warning");
      return;
    }
    const nextValue = !qrTorchEnabled;
    await qrScanner.applyVideoConstraints({ advanced: [{ torch: nextValue }] });
    qrTorchEnabled = nextValue;
    if (button) {
      button.setAttribute("aria-pressed", String(nextValue));
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2h8l-1 8H9L8 2Z"/><path d="m9 10-2 11h10l-2-11"/><path d="M10 14h4"/></svg>`;
      button.setAttribute("aria-label", nextValue ? "Matikan flash kamera" : "Nyalakan flash kamera");
    }
  } catch (error) {
    console.warn("Flash kamera tidak dapat diubah:", error);
    showRukunToast("Flash gagal diaktifkan", "Coba gunakan browser/perangkat yang mendukung flash kamera.", "warning");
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
  if ($("toggleQrTorch")) {
    $("toggleQrTorch").disabled = true;
    $("toggleQrTorch").setAttribute("aria-pressed", "false");
    $("toggleQrTorch").innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2h8l-1 8H9L8 2Z"/><path d="m9 10-2 11h10l-2-11"/><path d="M10 14h4"/></svg>`;
    $("toggleQrTorch").setAttribute("aria-label", "Nyalakan flash kamera");
  }
  qrTorchEnabled = false;

  setScanMessage("Pemindaian dihentikan.");
}


async function processScannedQr(decodedText) {
  let qrData;

  try {
    const scannedText = decodedText.trim();

    // Format 1: QR berupa JSON (format lama).
    if (scannedText.startsWith("{")) {
      qrData = JSON.parse(scannedText);
    }

    // Format 2: QR berupa URL (format baru).
    else if (
      scannedText.startsWith("http://") ||
      scannedText.startsWith("https://")
    ) {
      const url = new URL(scannedText);

      const houseId = url.searchParams.get("houseId") ||
                      url.searchParams.get("scan");

      const token = url.searchParams.get("token");

      qrData = {
        app: "RUKUN",
        houseId,
        token
      };
    } else {
      throw new Error("Format QR tidak dikenal.");
    }
  } catch (error) {
    console.error("QR parsing error:", error);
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


    // ==========================================
    // PEMERIKSAAN HAK AKSES BERDASARKAN ROLE
    // ==========================================
    const role = state.user?.role;

    // Hanya pengguna yang sudah login yang boleh lanjut.
    if (!state.user) {
      setScanMessage(
        "Silakan login terlebih dahulu untuk mengakses QR rumah.",
        "warning"
      );
      await stopQrScanner();
      return;
    }

    // WARGA: tidak boleh mencatat jimpitan.
    if (role === "warga") {
      await stopQrScanner();

      pendingJimpitan = null;

      setScanMessage(
        `QR rumah ${house.code || houseId} berhasil dibaca. Anda masuk sebagai Warga. Fitur pencatatan hanya tersedia untuk Petugas.`,
        "success"
      );

      return;
    }

    // ADMIN DAN PENGURUS: tidak boleh mencatat jimpitan.
    if (role !== "petugas") {
      await stopQrScanner();

      setScanMessage(
        "Fitur pencatatan jimpitan hanya dapat digunakan oleh Petugas.",
        "error"
      );

      return;
    }

    // ==========================================
    // VALIDASI KHUSUS PETUGAS
    // ==========================================

    if (getRTForWilayah(house.wilayah) !== getPetugasRT()) {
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

    // Simpan data rumah sementara.
      pendingJimpitan = {
        houseId,
        houseCode: house.code || houseId,
        houseOwnerName: getHouseOwnerLabel(house),
        wilayah: house.wilayah,
        officerId: state.user.uid,
        officerName: state.user.name,
        visitDate: today,
        tokenValidated: true,
        qrToken: String(qrData.token)
      };

      // Hentikan kamera.
      await stopQrScanner();

      // Tampilkan form pencatatan nominal.
      showJimpitanForm(pendingJimpitan);

      function showJimpitanForm(data) {
        const form = $("jimpitanForm");
        const houseInfo = $("jimpitanHouseInfo");

        if (!form || !houseInfo) {
          setScanMessage(
            "Form pencatatan nominal belum tersedia di halaman.",
            "error"
          );
          return;
        }

  const scannedHouse = getHouse(data.houseId);
  houseInfo.textContent =
    `${data.houseOwnerName || getHouseOwnerLabel(scannedHouse || {})} - ${data.wilayah || "-"}`;

  $("jimpitanAmount").value = "";

  form.hidden = false;

  setScanMessage(
    "QR berhasil divalidasi. Silakan masukkan nominal jimpitan.",
    "success"
  );
}

  } catch (error) {
    console.error("Pencatatan kunjungan gagal:", error);

    setScanMessage(
      "Gagal mencatat kunjungan ke Firebase. Periksa koneksi atau izin database.",
      "error"
    );
  }
}


async function saveJimpitan() {
  // WAJIB scan QR rumah terlebih dahulu
  if (
    !pendingJimpitan ||
    !pendingJimpitan.houseId ||
    pendingJimpitan.tokenValidated !== true ||
    !pendingJimpitan.visitDate
  ) {
    setScanMessage(
      "Silakan scan QR rumah terlebih dahulu sebelum mencatat penyerahan uang.",
      "error"
    );
    return;
  }

  const amountInput = $("jimpitanAmount");
  const saveButton = $("saveJimpitan");

  const rawAmount = String(amountInput?.value ?? "").trim();
  const amount = rawAmount === "-" ? 0 : Number(rawAmount);
  const note = $("jimpitanNote")?.value.trim() || "";

  if (
    rawAmount === "" ||
    !Number.isSafeInteger(amount) ||
    amount < 0
  ) {
    setScanMessage(
      "Masukkan nominal positif, 0, atau tanda - jika tidak ada jimpitan.",
      "error"
    );
    amountInput?.focus();
    return;
  }

  if (state.user?.role !== "petugas") {
    setScanMessage(
      "Hanya Petugas Jimpitan yang dapat mencatat setoran.",
      "error"
    );
    return;
  }

  // Pastikan QR berasal dari wilayah tugas Petugas
  if (getRTForWilayah(pendingJimpitan.wilayah) !== getPetugasRT()) {
    setScanMessage(
      "Rumah tersebut bukan wilayah tugas Anda.",
      "error"
    );
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = "Menyimpan...";

  try {
    const data = pendingJimpitan;

    // Ambil ulang data rumah langsung dari Firebase agar token QR
    // yang sudah diganti/dinonaktifkan tidak bisa dipakai lagi.
    const houseSnapshot = await get(
      ref(database, `houses/${data.houseId}`)
    );

    if (!houseSnapshot.exists()) {
      throw new Error("Rumah tidak ditemukan di Firebase.");
    }

    const house = { id: data.houseId, ...houseSnapshot.val() };

    if (house.active === false) {
      throw new Error("Rumah tidak ditemukan atau tidak aktif.");
    }

    const currentQrToken = String(house.qrToken || house.token || "");
    if (
      !data.qrToken ||
      !currentQrToken ||
      currentQrToken !== String(data.qrToken)
    ) {
      throw new Error("Token QR sudah berubah atau tidak valid. Silakan scan ulang.");
    }

    if (getRTForWilayah(house.wilayah) !== getPetugasRT()) {
      throw new Error("Rumah tersebut bukan wilayah tugas Anda.");
    }

    // Pastikan belum pernah dikunjungi hari ini di Firebase
    const visitSnapshot = await get(
      ref(database, `visits/${data.visitDate}/${data.houseId}`)
    );
    if (visitSnapshot.exists()) {
      throw new Error("Rumah ini sudah dikunjungi hari ini.");
    }

    // Pastikan belum pernah dikunjungi hari ini
    const existingVisit = (state.db.visits || []).find(
      visit =>
        visit.houseId === data.houseId &&
        visit.visitDate === data.visitDate
    );

    if (existingVisit) {
      throw new Error(
        "Rumah ini sudah dikunjungi hari ini."
      );
    }

    const paymentId = push(ref(database, "payments")).key;

    if (!paymentId) {
      throw new Error("Gagal membuat ID pembayaran.");
    }

    const now = new Date().toISOString();

    const paymentRecord = {
      id: paymentId,
      houseId: data.houseId,
      houseCode: data.houseCode,
      wilayah: data.wilayah,
      amount,
      note,
      officerId: state.user.uid,
      officerName: state.user.name,
      paymentDate: data.visitDate,
      createdAt: now,
      status: "tercatat",
      officerSubmitted: false
    };

    const visitRecord = {
      houseId: data.houseId,
      houseCode: data.houseCode,
      wilayah: data.wilayah,
      officerId: state.user.uid,
      officerName: state.user.name,
      visitDate: data.visitDate,
      createdAt: now,
      status: "visited",
      paymentId,
      note,
      amount
    };

    const visitPath =
      `visits/${data.visitDate}/${data.houseId}`;

    // Simpan pembayaran dan kunjungan sekaligus
    const updates = {};

    updates[`payments/${paymentId}`] = paymentRecord;
    updates[visitPath] = visitRecord;

    await update(ref(database), updates);

    // Sinkronkan data pembayaran di aplikasi
    state.db.payments = state.db.payments || [];

    state.db.payments = state.db.payments.filter(
      payment => payment.id !== paymentId
    );

    state.db.payments.push(paymentRecord);

    // Sinkronkan data kunjungan di aplikasi
    state.db.visits = state.db.visits || [];

    state.db.visits = state.db.visits.filter(
      visit =>
        !(
          visit.visitDate === data.visitDate &&
          visit.houseId === data.houseId
        )
    );

    state.db.visits.push({
      id: `${data.visitDate}_${data.houseId}`,
      ...visitRecord
    });

    // Kosongkan data QR setelah berhasil
    pendingJimpitan = null;

    $("jimpitanForm").hidden = true;

    if (amountInput) amountInput.value = "";
    if ($("jimpitanNote")) $("jimpitanNote").value = "";

    setScanMessage(
      amount === 0
        ? `Kunjungan rumah ${data.houseCode} berhasil dicatat tanpa penerimaan jimpitan (Rp 0).`
        : `Berhasil! Jimpitan Rp ${amount.toLocaleString("id-ID")} dari rumah ${data.houseCode} berhasil disimpan.`,
      "success"
    );

  } catch (error) {
    console.error("Gagal menyimpan jimpitan:", error);

    setScanMessage(
      `Gagal menyimpan jimpitan: ${error.message}`,
      "error"
    );

  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "Simpan Setoran";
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

  function buildNav() {
    if (!state.user) return;

    const nav = $("sideNav");
    if (!nav) return;

    const menus = MENUS[state.user.role] || [];

    nav.innerHTML = menus.map(([name, icon]) => `
      <button
        type="button"
        class="nav-item ${state.page === name ? "active" : ""}"
        data-page="${esc(name)}"
      >
        <span class="nav-icon">${icon || "○"}</span>
        <span class="nav-label">${esc(name)}</span>
      </button>
    `).join("");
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

    html = withExportButton(html, page);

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
    if (type === "expense" && state.user?.role !== "pengurus") {
      showRukunToast(
        "Akses ditolak",
        "Hanya Pengurus yang dapat menambah atau mengedit pengeluaran.",
        "warning"
      );
      return;
    }

    // Petugas hanya boleh mencatat penyerahan uang setelah scan QR
    // menghasilkan minimal satu kunjungan yang tersimpan.
    if (type === "deposit" && state.user?.role === "petugas") {
      const officerId = String(state.user.uid || state.user.id || "");
      const hasVisit = (state.db.visits || []).some(
        visit => String(visit.officerId || "") === officerId
      );
      if (!hasVisit) {
        showRukunToast(
          "Belum ada kunjungan",
          "Scan QR rumah dan simpan minimal satu kunjungan terlebih dahulu sebelum mencatat penyerahan uang.",
          "warning"
        );
        return;
      }
    }

    const collection = ({
      resident: "residents",
      house: "houses",
      officer: "officers",
      pengurus: "pengurus",
      expense: "expenses",
      deposit: "deposits",
      visit: "visits"
    })[type];

    if (!collection) return;

    const item = id
    ? state.db[collection].find(
        (record) => record.id === id
      )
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
          <label>Jenis kelamin</label>
          <select class="field-control" name="gender" required>
            <option value="male" ${(item?.gender || "male") === "male" ? "selected" : ""}>Laki-laki (Bp)</option>
            <option value="female" ${item?.gender === "female" ? "selected" : ""}>Perempuan (Ibu)</option>
          </select>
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
          <select class="field-control" name="wilayahTugas" required>
            <option value="">Pilih RT tugas</option>
            ${RT_TUGAS.map((rt) => `
              <option value="${rt}" ${normalizeRT(item?.wilayahTugas || item?.wilayah) === rt ? "selected" : ""}>${rt}${rt === "RT 1" ? " (Kulonan + Tengahan)" : " (Wetanan)"}</option>
            `).join("")}
          </select>
          <small>RT 1 mencakup Kulonan dan Tengahan. RT 2 mencakup Wetanan.</small>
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

    // FORM PENGURUS
    else if (type === "pengurus") {
      title = edit ? "Edit Data Pengurus" : "Tambah Pengurus";

      fields = `
        <div class="form-field">
          <label>Nama lengkap</label>
          <input
            class="field-control"
            name="name"
            maxlength="100"
            required
            value="${esc(item?.name || "")}"
            placeholder="Nama lengkap pengurus"
          >
        </div>

        <div class="form-field">
          <label>Email</label>
          <input
            class="field-control"
            type="email"
            name="email"
            required
            value="${esc(item?.email || "")}"
          >
          ${edit ? `
            <small>Email tidak dapat diubah melalui form ini.</small>
          ` : ""}
        </div>

        ${edit ? "" : `
          <div class="form-field">
            <label>Password awal</label>
            <input
              class="field-control"
              type="password"
              name="password"
              minlength="8"
              required
              autocomplete="new-password"
              placeholder="Minimal 8 karakter"
            >
          </div>
        `}

        <div class="form-field">
          <label>Nomor telepon</label>
          <input
            class="field-control"
            name="phone"
            maxlength="20"
            inputmode="tel"
            value="${esc(item?.phone || "")}"
          >
        </div>

        <div class="form-field">
          <label>Wilayah tugas Pengurus</label>
          <select class="field-control" name="wilayahTugas" required>
            <option value="" disabled ${!(item?.wilayahTugas || item?.wilayah) ? "selected" : ""}>Pilih RT tugas</option>
            <option value="RT 1" ${normalizeRT(Array.isArray(item?.wilayahTugas) ? item.wilayahTugas[0] : (item?.wilayahTugas || item?.wilayah)) === "RT 1" ? "selected" : ""}>RT 1 (Kulonan + Tengahan)</option>
            <option value="RT 2" ${normalizeRT(Array.isArray(item?.wilayahTugas) ? item.wilayahTugas[0] : (item?.wilayahTugas || item?.wilayah)) === "RT 2" ? "selected" : ""}>RT 2 (Wetanan)</option>
          </select>
          <small>Pengurus RT 1 menangani Kulonan dan Tengahan. Pengurus RT 2 menangani Wetanan.</small>
        </div>

        <div class="form-field">
          <label>Status akun</label>
          <select class="field-control" name="active">
            <option value="true"
              ${item?.active !== false ? "selected" : ""}>
              Aktif
            </option>

            <option value="false"
              ${item?.active === false ? "selected" : ""}>
              Nonaktif
            </option>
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
    else if (type === "expense") {
      title = edit ? "Edit Pengeluaran" : "Tambah Pengeluaran";

      fields = `
        <div class="form-field">
          <label>Keterangan pengeluaran</label>
          <input
            class="field-control"
            name="description"
            maxlength="200"
            required
            value="${esc(item?.description || "")}"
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
            value="${Number(item?.amount || 0)}"
          >
        </div>
      `;
    }

    // FORM RIWAYAT KUNJUNGAN
    else if (type === "visit") {
      title = "Edit Riwayat Kunjungan";

      fields = `
        <div class="form-field">
          <label>Nominal Jimpitan (Rp)</label>
          <input
            class="field-control"
            type="number"
            name="amount"
            min="1"
            step="1"
            required
            value="${Number(item?.amount || 0)}"
          >
        </div>

        <div class="form-field">
          <label>Keterangan</label>
          <textarea
            class="field-control"
            name="note"
            rows="3"
            maxlength="500"
            placeholder="Masukkan keterangan kunjungan"
          >${esc(item?.note || "")}</textarea>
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
              class="btn-secondary"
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

  // =====================================================
  // POPUP PILIH TUJUAN BERBAGI LAPORAN
  // =====================================================
  function openReportShareModal() {
  closeModal(false);

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.id = "rukunModal";

  backdrop.innerHTML = `
    <section
      class="modal-card report-share-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modalTitle"
    >
      <div class="modal-head">
        <h3 id="modalTitle">Bagikan Laporan</h3>

        <button
          type="button"
          class="modal-close"
          data-close-modal
          aria-label="Tutup"
        >×</button>
      </div>

      <div class="report-share-content">

        <p class="panel-sub report-share-description">
          Pilih aplikasi tujuan berbagi laporan.
        </p>

        <div class="report-share-options">

          <button
            type="button"
            class="report-share-button whatsapp"
            data-report-destination="whatsapp"
            title="WhatsApp"
            aria-label="WhatsApp"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20.5 11.7a8.5 8.5 0 0 1-12.6 7.4L3 20.5l1.4-4.7a8.5 8.5 0 1 1 16.1-4.1Z"/>
              <path d="M8.2 7.8c.3-.5.6-.5.9-.5h.5c.2 0 .4.1.5.4l.8 1.9c.1.2.1.4-.1.6l-.6.7c-.2.2-.2.4-.1.6.6 1 1.5 1.9 2.5 2.4.2.1.4.1.6-.1l.8-.9c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.3.4.5 0 .3-.2 1.1-.7 1.5-.5.5-1.2.7-1.9.6-1.1-.2-2.5-.8-3.9-2.1-1.6-1.4-2.5-3.1-2.8-4.2-.2-.8.1-1.6.7-2.2Z"/>
            </svg>
          </button>

          <button
            type="button"
            class="report-share-button telegram"
            data-report-destination="telegram"
            title="Telegram"
            aria-label="Telegram"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m21 3-7.2 18-3.8-7-7-3.8L21 3Z"/>
              <path d="m10 14 11-11"/>
            </svg>
          </button>

          <button
            type="button"
            class="report-share-button email"
            data-report-destination="email"
            title="Email"
            aria-label="Email"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2"/>
              <path d="m3 7 9 7 9-7"/>
            </svg>
          </button>

          <button
            type="button"
            class="report-share-button other"
            data-report-destination="other"
            title="Lainnya"
            aria-label="Lainnya"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="18" cy="5" r="3"/>
              <circle cx="6" cy="12" r="3"/>
              <circle cx="18" cy="19" r="3"/>
              <path d="m8.7 10.7 6.6-4.4M8.7 13.3l6.6 4.4"/>
            </svg>
          </button>

        </div>
      </div>
    </section>
  `;

  document.body.appendChild(backdrop);
}

// =====================================================
// POPUP PILIH FORMAT LAPORAN
// =====================================================
function openReportFormatModal(destination) {
  closeModal(false);

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.id = "rukunModal";
  backdrop.dataset.destination = destination;

  backdrop.innerHTML = `
    <section
      class="modal-card report-share-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modalTitle"
    >
      <div class="modal-head">
        <h3 id="modalTitle">Pilih Format Laporan</h3>

        <button
          type="button"
          class="modal-close"
          data-close-modal
          aria-label="Tutup"
        >×</button>
      </div>

      <div class="report-share-content">

        <p class="panel-sub report-share-description">
          Pilih format file yang ingin dibagikan.
        </p>

        <div class="report-share-options">

          <!-- FORMAT PDF -->
          <button
            type="button"
            class="report-format-button pdf"
            data-final-report-format="pdf"
            title="PDF"
            aria-label="PDF"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <path d="M14 2v6h6"/>
              <path d="M8 13h2a1.5 1.5 0 0 1 0 3H8v-3Z"/>
              <path d="M13 16v-3h1a1.5 1.5 0 0 1 0 3h-1Z"/>
              <path d="M18 13h-2v3m0-1.5h1.5"/>
            </svg>
          </button>

          <!-- FORMAT JPEG -->
          <button
            type="button"
            class="report-format-button jpeg"
            data-final-report-format="jpeg"
            title="JPEG"
            aria-label="JPEG"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="2"/>
              <circle cx="8.5" cy="8.5" r="1.5"/>
              <path d="m21 15-5-5L5 21"/>
              <path d="m14 21 3-3 4 4"/>
            </svg>
          </button>

        </div>
      </div>
    </section>
  `;

  document.body.appendChild(backdrop);
}

  // =========================================================
  // SIMPAN DATA FORM
  // =========================================================
  async function saveModal(form) {
    if (!state.modal) return;

    const { type, id } = state.modal;

    // Pengamanan kedua: validasi ulang saat form disimpan agar Petugas
    // tidak dapat melewati syarat kunjungan dengan membuka modal langsung.
    if (type === "deposit" && state.user?.role === "petugas") {
      const officerId = String(state.user.uid || state.user.id || "");
      const hasVisit = (state.db.visits || []).some(
        visit => String(visit.officerId || "") === officerId
      );
      if (!hasVisit) {
        closeModal();
        showRukunToast(
          "Belum ada kunjungan",
          "Scan QR rumah dan simpan minimal satu kunjungan terlebih dahulu sebelum mencatat penyerahan uang.",
          "warning"
        );
        return;
      }
    }

    const values = Object.fromEntries(
      new FormData(form).entries()
    );

    values.active = values.active === "true";
    if (type === "pengurus") {
      const assignedRT = normalizeRT(values.wilayahTugas);
      values.wilayahTugas = assignedRT ? [assignedRT] : [];
      delete values.wilayah;
    }

    if (type === "officer") {
      const assignedRT = normalizeRT(values.wilayahTugas);
      values.wilayahTugas = assignedRT;
      values.wilayah = assignedRT; // kompatibilitas dengan pembacaan profil lama
    }

    const collection = ({
      resident: "residents",
      house: "houses",
      officer: "officers",
      pengurus: "users",
      expense: "expenses",
      deposit: "deposits",
      visit: "visits"
    })[type];

    if (!collection) return;

    // VALIDASI WARGA
    if (type === "resident") {
      values.name = values.name.trim();
      values.phone = (values.phone || "").trim();
      values.houseId = values.houseId || "";
      values.gender = values.gender === "female" ? "female" : "male";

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

      // Pastikan nilai status menjadi boolean
      values.active = String(values.active) === "true";

      console.log("STATUS PETUGAS:", values.active);

      if (!values.name || !values.email) {
        return alert("Nama dan email petugas wajib diisi.");
      }

      if (!RT_TUGAS.includes(normalizeRT(values.wilayahTugas))) {
        return alert("Pilih RT tugas yang valid.");
      }

      const emailExists = state.db.officers.some(
        officer => officer.email?.toLowerCase() === values.email
          && officer.id !== id
      );

      if (emailExists) {
        return alert("Email petugas sudah digunakan.");
      }
    }

    // EDIT RIWAYAT KUNJUNGAN
      if (type === "visit") {
        try {
          const visit = state.db.visits.find(
            item => item.id === id
          );

          if (!visit) return;

          const amount = Number(values.amount);
          const note = (values.note || "").trim();

          if (!Number.isSafeInteger(amount) || amount <= 0) {
            showRukunToast(
              "Nominal tidak valid",
              "Masukkan nominal jimpitan yang benar.",
              "warning"
            );
            return;
          }

          const visitPath =
            `visits/${visit.visitDate}/${visit.houseId}`;

          // Update langsung pada node kunjungan
          console.log("Mencoba memperbarui kunjungan:", visitPath);

          await update(
            ref(database, visitPath),
            {
              amount: amount,
              note: note,
              updatedAt: new Date().toISOString()
            }
          );

          console.log("UPDATE VISITS BERHASIL");

          // Jika ada pembayaran terkait, perbarui juga
          if (visit.paymentId) {
            await update(
              ref(database, `payments/${visit.paymentId}`),
              {
                amount: amount,
                note: note,
                updatedAt: new Date().toISOString()
              }
            );

            console.log("UPDATE PAYMENTS BERHASIL");
          }

          await loadFirebaseData();

          closeModal();
          renderPage(state.page);

          showRukunToast(
            "Berhasil diperbarui",
            "Nominal dan keterangan kunjungan berhasil diperbarui.",
            "success"
          );

        } catch (error) {
          console.error("Gagal mengedit riwayat:", error);

          showRukunToast(
            "Gagal memperbarui riwayat",
            error.message || "Periksa koneksi dan Security Rules Firebase.",
            "error"
          );
        }

        return;
      }

    // SIMPAN DATA WARGA, RUMAH, PETUGAS, DAN PENGURUS KE FIREBASE
    if (["resident", "house", "officer", "pengurus"].includes(type)) {
      try {
        let recordId = id;

        // NORMALISASI DATA PENGURUS
        if (type === "pengurus") {
          values.name = values.name.trim();
          values.email = values.email.trim().toLowerCase();
          values.phone = (values.phone || "").trim();

          if (!values.name || !values.email) {
            showRukunToast(
              "Data belum lengkap",
              "Nama dan email Pengurus wajib diisi.",
              "info"
            );
            return;
          }

          // Validasi password hanya saat tambah Pengurus
          if (!id && (!values.password || values.password.length < 8)) {
            showRukunToast(
              "Password tidak valid",
              "Password awal minimal 8 karakter.",
              "info"
            );
            return;
          }

          // Periksa email duplikat
          const emailExists = (state.db.pengurus || []).some(
            pengurus =>
              pengurus.email?.toLowerCase() === values.email &&
              pengurus.id !== id
          );

          if (emailExists) {
            showRukunToast(
              "Email sudah digunakan",
              "Gunakan email lain untuk akun Pengurus.",
              "warning"
            );
            return;
          }
        }

        // NORMALISASI DATA PETUGAS
        if (type === "officer") {
          values.name = values.name.trim();
          values.email = values.email.trim().toLowerCase();
          values.phone = values.phone.trim();
        }

        // Status sudah berupa boolean dari awal fungsi
        console.log("STATUS PETUGAS:", values.active);

        // BUAT RECORD
        let record = { ...values };

        // PROSES AKUN PETUGAS DAN PENGURUS
        if (type === "officer" || type === "pengurus") {
          const password = values.password || "";

          // Buat akun Firebase Auth hanya untuk akun baru
          if (!id) {
            if (password.length < 8) {
              showRukunToast(
                "Password tidak valid",
                "Password awal minimal 8 karakter.",
                "info"
              );
              return;
            }

            const credential = await createUserWithEmailAndPassword(
              staffAuth,
              values.email,
              password
            );

            recordId = credential.user.uid;

            await signOut(staffAuth);
          }

          // Password tidak disimpan ke Realtime Database
          delete record.password;

         record = {
          ...record,
          role: type === "officer" ? "petugas" : "pengurus",
          status: "approved",
          active: values.active,
          updatedAt: new Date().toISOString()
        };

          if (!id) {
            record.createdAt = new Date().toISOString();
          }
        }

        // PROSES WARGA DAN RUMAH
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

        // TENTUKAN LOKASI PENYIMPANAN FIREBASE
        const firebasePath =
          type === "officer" || type === "pengurus"
            ? `users/${recordId}`
            : `${collection}/${recordId}`;

        // SIMPAN KE FIREBASE
        await set(ref(database, firebasePath), record);

        // MUAT ULANG DATA
        await loadFirebaseData();

        closeModal();
        renderPage(state.page);

        const label =
          type === "pengurus" ? "Pengurus" :
          type === "officer" ? "Petugas" :
          type === "resident" ? "Warga" :
          "Rumah";

        showRukunToast(
          `${label} berhasil disimpan`,
          `Data ${label.toLowerCase()} berhasil disimpan ke Firebase.`,
          "success"
        );

      } catch (error) {
        console.error("Gagal menyimpan data:", error);

        // Pastikan akun sekunder keluar jika masih login
        try {
          if (staffAuth.currentUser) {
            await signOut(staffAuth);
          }
        } catch (signOutError) {
          console.error("Gagal keluar dari akun sekunder:", signOutError);
        }

        showRukunToast(
          "Gagal menyimpan data",
          error.message || "Periksa koneksi internet dan coba kembali.",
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

      if (type === "deposit") {
        values.createdAt = new Date().toISOString();
        values.id = nextId("S", state.db.deposits);
        values.officerId = state.user.id || "";
        values.officerName = state.user.name;
        values.note = (values.note || "").trim();
        values.officerConfirmed = values.officerConfirmed === "true";
        values.managerConfirmed = false;
        values.status = "Menunggu verifikasi";
        state.db[collection].push(values);
      } else {
        if (state.user?.role !== "pengurus") {
          return showRukunToast(
            "Akses ditolak",
            "Hanya Pengurus yang dapat mengubah data pengeluaran.",
            "warning"
          );
        }

        values.description = (values.description || "").trim();
        if (!values.description) {
          return alert("Keterangan pengeluaran wajib diisi.");
        }

        if (id) {
          const expenseIndex = state.db.expenses.findIndex(
            item => String(item.id) === String(id)
          );
          if (expenseIndex < 0) {
            return alert("Data pengeluaran tidak ditemukan.");
          }

          state.db.expenses[expenseIndex] = {
            ...state.db.expenses[expenseIndex],
            ...values,
            updatedAt: new Date().toISOString()
          };
        } else {
          values.id = nextId("E", state.db.expenses);
          values.createdAt = new Date().toISOString();
          state.db.expenses.push(values);
        }
      }

      if (type === "expense") {
        const savedExpense = state.db.expenses.find(
          item => String(item.id) === String(id || values.id)
        );
        if (!savedExpense) {
          throw new Error("Data pengeluaran tidak ditemukan setelah disimpan.");
        }
        await set(ref(database, `expenses/${savedExpense.id}`), savedExpense);
      }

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

      // KHUSUS HAPUS RIWAYAT KUNJUNGAN
      if (type === "visit") {
        const visit = state.db.visits.find(
          item => item.id === id
        );

        if (!visit) {
          showRukunToast(
            "Data tidak ditemukan",
            "Riwayat kunjungan tidak ditemukan.",
            "warning"
          );
          return;
        }

        // Petugas hanya boleh menghapus riwayat miliknya sendiri
        if (
          state.user?.role === "petugas" &&
          visit.officerId !== auth.currentUser?.uid
        ) {
          showRukunToast(
            "Akses ditolak",
            "Kamu hanya bisa menghapus riwayat kunjungan milik sendiri.",
            "warning"
          );
          return;
        }

        const confirmed = await showRukunConfirm(
          "Hapus riwayat kunjungan",
          "Apakah kamu yakin ingin menghapus riwayat kunjungan dan pembayaran terkait? Tindakan ini tidak dapat dibatalkan.",
          "Ya, Hapus"
        );

        if (!confirmed) return;

        try {
          const updates = {};

          updates[
            `visits/${visit.visitDate}/${visit.houseId}`
          ] = null;

          if (visit.paymentId) {
            updates[
              `payments/${visit.paymentId}`
            ] = null;
          }

          await update(ref(database), updates);

          await loadFirebaseData();
          closeModal();
          renderPage(state.page);

          showRukunToast(
            "Berhasil",
            "Riwayat kunjungan dan pembayaran terkait berhasil dihapus.",
            "success"
          );

        } catch (error) {
          console.error("Gagal menghapus riwayat:", error);

          showRukunToast(
            "Gagal menghapus riwayat",
            error.message || "Periksa Firebase Security Rules.",
            "error"
          );
        }

        return;
      }

      // DATA LAINNYA
      if (type === "expense" && state.user?.role !== "pengurus") {
        showRukunToast(
          "Akses ditolak",
          "Hanya Pengurus yang dapat menghapus pengeluaran.",
          "warning"
        );
        return;
      }

      const collection = ({
        resident: "residents",
        house: "houses",
        officer: "officers",
        pengurus: "pengurus",
        expense: "expenses"
      })[type];

      if (!collection) return;

      // CEK KETERKAITAN RUMAH DENGAN WARGA
      if (
        type === "house" &&
        state.db.residents.some(resident => resident.houseId === id)
      ) {
        showRukunToast(
          "Rumah tidak dapat dihapus",
          "Rumah masih terhubung dengan data warga. Pindahkan warga terlebih dahulu.",
          "warning"
        );
        return;
      }

      // CEK RIWAYAT KUNJUNGAN RUMAH
      if (
        type === "house" &&
        state.db.visits.some(visit => visit.houseId === id)
      ) {
        showRukunToast(
          "Rumah tidak dapat dihapus",
          "Rumah memiliki riwayat kunjungan.",
          "warning"
        );
        return;
      }

      const record = state.db[collection]?.find(
        item => item.id === id
      );

      if (!record) return;

      const recordLabel =
        type === "resident" ? "warga" :
        type === "house" ? "rumah" :
        type === "officer" ? "petugas" :
        type === "expense" ? "pengeluaran" :
        "pengurus";

      const confirmed = await showRukunConfirm(
        `Hapus ${recordLabel}`,
        `Apakah kamu yakin ingin menghapus data ${recordLabel} ${record.name || ""}? Tindakan ini tidak dapat dibatalkan.`,
        "Ya, Hapus"
      );

      if (!confirmed) return;

      try {
        if (type === "officer") {
          await update(ref(database, `users/${id}`), {
            active: false,
            status: "disabled",
            updatedAt: new Date().toISOString()
          });
        } else if (type === "pengurus") {
          await remove(ref(database, `users/${id}`));
        } else {
          await remove(ref(database, `${collection}/${id}`));
        }

        if (type === "expense") {
          state.db.expenses = (state.db.expenses || []).filter(
            item => String(item.id) !== String(id)
          );
          saveCollection("expenses");
        }

        await loadFirebaseData();
        renderPage(state.page);

        showRukunToast(
          "Berhasil",
          type === "officer"
            ? "Akun Petugas berhasil dinonaktifkan."
            : `Data ${recordLabel} berhasil dihapus.`,
          "success"
        );

      } catch (error) {
        console.error("Gagal menghapus data:", error);

        showRukunToast(
          "Gagal menghapus data",
          error.message || "Periksa koneksi dan Firebase Security Rules.",
          "error"
        );
      }
    }

  // =========================================================
  // PENCARIAN DATA
  // =========================================================

  function filterTable(type, query) {
    const q = String(query || "").trim().toLowerCase();

    if (type === "resident") {
      let baseItems = [...(state.db.residents || [])];
      const readOnly = state.user?.role !== "admin";
      if (state.user?.role === "pengurus") {
        const allowed = new Set((state.db.houses || [])
          .filter(house => getPengurusWilayahTugas().includes(getRTForWilayah(house.wilayah)))
          .map(house => String(house.id)));
        baseItems = baseItems.filter(resident => allowed.has(String(resident.houseId)));
      } else if (state.user?.role === "petugas") {
        const allowed = new Set((state.db.houses || [])
          .filter(house => getRTForWilayah(house.wilayah) === getPetugasRT())
          .map(house => String(house.id)));
        baseItems = baseItems.filter(resident => allowed.has(String(resident.houseId)));
      }
      const items = baseItems.filter(resident => [
        resident.id, resident.name, resident.phone, getHouse(resident.houseId)?.code
      ].some(value => String(value || "").toLowerCase().includes(q)));
      const target = $("residentTable");
      if (target) target.innerHTML = table(
        ["ID Warga", "Nama Warga", "Jenis Kelamin", "No. Telepon", "Rumah", "Aksi"],
        residentRows(items, readOnly),
        "Tidak ditemukan data warga."
      );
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
      officer.wilayahTugas,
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
      <article class="qr-card">

        <h2>e-JIMPITAN</h2>

        <strong class="house-code">
          ${esc(house.code || house.id)}
        </strong>

        <div class="owner-name">
          ${esc(getHouseOwnerLabel(house))}
        </div>

        ${
          qr
            ? `
              <img
                class="qr-image"
                src="${qr}"
                alt="QR ${esc(house.code || house.id)}"
              >
            `
            : `
              <div class="qr-error">
                QR tidak tersedia
              </div>
            `
        }

        <div class="house-address">
          ${esc(house.address || "-")}
        </div>

        <div class="house-region">
          Wilayah: ${esc(normalizeRT(house.wilayah) || "Belum ditentukan")}
        </div>

        <p class="qr-caption">
          Scan QR untuk verifikasi kunjungan rumah
        </p>

      </article>
    `;
  }).join("");

  const printWindow = window.open(
    "",
    "_blank",
    "width=1100,height=800"
  );

  if (!printWindow) {
    return alert("Izinkan pop-up browser untuk mencetak QR.");
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">

      <meta
        name="viewport"
        content="width=device-width, initial-scale=1.0"
      >

      <title>Cetak QR e-Jimpitan</title>

      <style>
        * {
          box-sizing: border-box;
        }

        body {
          margin: 0;
          padding: 24px;
          font-family: Arial, sans-serif;
          background: #f8fafc;
          color: #0f172a;
        }

        .print-container {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 18px;
          max-width: 1200px;
          margin: 0 auto;
        }

        .qr-card {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: flex-start;
          text-align: center;

          min-height: 340px;
          padding: 22px 16px;

          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 14px;

          break-inside: avoid;
          page-break-inside: avoid;
        }

        .qr-card h2 {
          margin: 0 0 8px;
          font-size: 21px;
          font-weight: 700;
          color: #0f766e;
          letter-spacing: 0.3px;
        }

        .house-code {
          display: block;
          margin-bottom: 5px;
          font-size: 18px;
          font-weight: 700;
          color: #0f172a;
        }

        .owner-name {
          min-height: 23px;
          margin-bottom: 12px;
          font-size: 15px;
          color: #334155;
        }

        .qr-image {
          display: block;
          width: 170px;
          height: 170px;
          object-fit: contain;
          margin: 0 auto 12px;
        }

        .qr-error {
          width: 170px;
          height: 170px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 1px dashed #cbd5e1;
          color: #dc2626;
          font-size: 12px;
        }

        .house-address {
          margin-top: 0;
          font-size: 13px;
          color: #64748b;
        }

        .house-region {
          margin-top: 9px;
          font-size: 12px;
          color: #64748b;
        }

        .qr-caption {
          margin: 12px 0 0;
          font-size: 11px;
          line-height: 1.4;
          color: #64748b;
        }

        @media screen and (max-width: 800px) {
          .print-container {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media screen and (max-width: 500px) {
          .print-container {
            grid-template-columns: 1fr;
          }
        }

        @page {
          size: A4;
          margin: 10mm;
        }

        @media print {
          body {
            padding: 0;
            background: #ffffff;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          .print-container {
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 10px;
            max-width: none;
          }

          .qr-card {
            min-height: 0;
            padding: 12px 8px;
            border: 1px solid #cbd5e1;
            border-radius: 8px;
          }

          .qr-image {
            width: 135px;
            height: 135px;
          }

          .qr-card h2 {
            font-size: 17px;
          }

          .house-code {
            font-size: 15px;
          }

          .owner-name {
            font-size: 12px;
          }

          .house-address,
          .house-region {
            font-size: 10px;
          }

          .qr-caption {
            font-size: 9px;
          }
        }
      </style>
    </head>

    <body>

      <main class="print-container">
        ${cards}
      </main>

      <script>
        window.onload = async () => {
          const images = Array.from(
            document.querySelectorAll(".qr-image")
          );

          await Promise.all(
            images.map((img) => {
              if (img.complete) {
                return Promise.resolve();
              }

              return new Promise((resolve) => {
                img.onload = resolve;
                img.onerror = resolve;
              });
            })
          );

          window.print();
        };
      <\/script>

    </body>
    </html>
  `);

  printWindow.document.close();
}
  
// Kirim seluruh rincian jimpitan Petugas untuk tanggal scan yang dipilih.
async function submitDailyJimpitan(dateKey = todayKey()) {
  if (state.user?.role !== "petugas") {
    showRukunToast("Akses ditolak", "Fitur ini hanya untuk Petugas.", "warning");
    return;
  }

  const officerId = String(state.user.uid || state.user.id || "");
  const targetDate = String(dateKey || todayKey());
  const payments = (state.db.payments || []).filter(payment =>
    String(payment.officerId || "") === officerId &&
    String(payment.paymentDate || payment.createdAt?.slice(0, 10) || "Tanggal tidak diketahui") === targetDate &&
    payment.officerSubmitted !== true &&
    payment.managerConfirmed !== true
  );

  if (!payments.length) {
    showRukunToast("Belum ada jimpitan", "Lakukan kunjungan dan simpan pencatatan QR terlebih dahulu.", "warning");
    return;
  }

  const total = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const confirmed = await showRukunConfirm(
    "Setorkan Jimpitan",
    `Kirim ${payments.length} rincian kunjungan tanggal ${targetDate} dengan total ${rupiah(total)} kepada Pengurus?`,
    "Ya, Setorkan"
  );
  if (!confirmed) return;

  try {
    const now = new Date().toISOString();
    const updates = {};
    payments.forEach(payment => {
      updates[`payments/${payment.id}/officerSubmitted`] = true;
      updates[`payments/${payment.id}/officerSubmittedAt`] = now;
    });
    await update(ref(database), updates);

    state.db.payments = (state.db.payments || []).map(payment =>
      payments.some(item => item.id === payment.id)
        ? { ...payment, officerSubmitted: true, officerSubmittedAt: now }
        : payment
    );
    saveCollection("payments");
    await loadFirebaseData();
    renderPage("Setoran");
    showRukunToast("Berhasil disetorkan", `Total ${rupiah(total)} dari ${payments.length} kunjungan tanggal ${targetDate} telah dikirim kepada Pengurus.`, "success");
  } catch (error) {
    console.error("Gagal mengirim setoran harian:", error);
    showRukunToast("Gagal menyetorkan", error.message || "Periksa koneksi dan aturan Firebase.", "error");
  }
}

// Hapus setoran milik Petugas yang belum dikonfirmasi Pengurus.
async function deleteOwnDeposit(depositId) {
  if (state.user?.role !== "petugas") {
    showRukunToast("Akses ditolak", "Fitur ini hanya untuk Petugas.", "warning");
    return;
  }

  const deposit = (state.db.deposits || []).find(
    item => String(item.id) === String(depositId)
  );
  if (!deposit) {
    showRukunToast("Data tidak ditemukan", "Setoran tersebut sudah tidak tersedia.", "warning");
    return;
  }

  const currentOfficerId = String(state.user.uid || state.user.id || "");
  if (String(deposit.officerId || "") !== currentOfficerId) {
    showRukunToast("Akses ditolak", "Anda hanya dapat menghapus setoran milik sendiri.", "warning");
    return;
  }

  if (deposit.managerConfirmed === true) {
    showRukunToast("Tidak dapat dihapus", "Setoran yang sudah diterima Pengurus tidak dapat dihapus.", "warning");
    return;
  }

  const confirmed = await showRukunConfirm(
    "Hapus Setoran",
    `Hapus setoran sebesar ${rupiah(deposit.amount)}? Data yang dihapus tidak dapat dikembalikan.`,
    "Ya, Hapus"
  );
  if (!confirmed) return;

  const previousDeposits = state.db.deposits || [];
  state.db.deposits = previousDeposits.filter(
    item => String(item.id) !== String(depositId)
  );

  if (!saveCollection("deposits")) {
    state.db.deposits = previousDeposits;
    return;
  }

  renderPage("Setoran");
  showRukunToast("Berhasil", "Riwayat setoran berhasil dihapus.", "success");
}

// =========================================================
// Filter tanggal riwayat monitoring kunjungan
document.addEventListener("change", event => {
  if (event.target?.id === "monitoring-history-date") {
    monitoringHistoryDate = event.target.value || todayKey();
    renderPage("Monitoring Kunjungan");
  }
});

// EVENT LISTENER
// =========================================================
document.addEventListener("click", async (event) => {

    // =======================================================
  // PAGINATION TABEL RUKUN
  // =======================================================
  const paginationButton = event.target.closest(".rukun-page-btn");

  if (paginationButton && !paginationButton.disabled) {
    const pagination = paginationButton.closest(".rukun-pagination");
    const tableWrap = pagination?.closest(".table-wrap");

    if (!pagination || !tableWrap) return;

    const rows = [
      ...tableWrap.querySelectorAll("[data-pagination-row]")
    ];

    const pageSize = Number(pagination.dataset.pageSize) || 10;
    const total = Number(pagination.dataset.total) || rows.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    let currentPage =
      Number(pagination.dataset.currentPage) || 1;

    currentPage += Number(paginationButton.dataset.pageDirection);
    currentPage = Math.max(1, Math.min(totalPages, currentPage));

    pagination.dataset.currentPage = currentPage;

    const start = (currentPage - 1) * pageSize;
    const end = Math.min(start + pageSize, total);

    rows.forEach((row, index) => {
      row.style.display =
        index >= start && index < end ? "" : "none";
    });

    const info = pagination.querySelector(".rukun-pagination-info");
    const number = pagination.querySelector(".rukun-page-number");

    const previous = pagination.querySelector(
      '[data-page-direction="-1"]'
    );

    const next = pagination.querySelector(
      '[data-page-direction="1"]'
    );

    if (info) {
      info.textContent =
        `Menampilkan ${start + 1}–${end} dari ${total} data`;
    }

    if (number) {
      number.textContent = `${currentPage} / ${totalPages}`;
    }

    if (previous) previous.disabled = currentPage <= 1;
    if (next) next.disabled = currentPage >= totalPages;

    return;
  }

// BUKA INFORMASI TAGIHAN
const infoButton = event.target.closest(
  ".info-tagihan-toggle"
);

if (infoButton) {
  const panel = document.getElementById("infoTagihanPanel");

  if (panel) panel.hidden = false;
  return;
}

// TUTUP DENGAN TOMBOL
if (event.target.closest("[data-close-info-tagihan]")) {
  const panel = document.getElementById("infoTagihanPanel");

  if (panel) panel.hidden = true;
  return;
}

// TUTUP JIKA AREA GELAP DIKLIK
if (event.target.id === "infoTagihanPanel") {
  event.target.hidden = true;
  return;
}

// INFORMASI PEMBAYARAN WARGA
const residentInfoButton = event.target.closest("[data-resident-info]");
if (residentInfoButton) {
  openResidentInfoModal(residentInfoButton.dataset.residentInfo);
  return;
}

// EKSPOR EXCEL
const exportButton = event.target.closest("[data-export-page]");

if (exportButton) {
  exportCurrentPageToExcel(
    exportButton.dataset.exportPage
  );
  return;
}

// SCAN QR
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

  const torchButton = event.target.closest("#toggleQrTorch");
  if (torchButton) {
    await toggleQrTorch();
    return;
  }

  // KLIK TOMBOL BAGIKAN
  const shareReportButton = event.target.closest("[data-share-report]");

  if (shareReportButton) {
    openReportShareModal();
    return;
  }

  // PILIH APLIKASI TUJUAN
  const destinationButton = event.target.closest(
    "[data-report-destination]"
  );

  if (destinationButton) {
    const destination = destinationButton.dataset.reportDestination;

    openReportFormatModal(destination);
    return;
  }

  // PILIH FORMAT PDF / JPG
  const finalFormatButton = event.target.closest(
    "[data-final-report-format]"
  );

  if (finalFormatButton) {
    const format = finalFormatButton.dataset.finalReportFormat;
    const destination = $("rukunModal")?.dataset.destination;

    if (!destination || !["pdf", "jpeg"].includes(format)) return;

    finalFormatButton.disabled = true;

    try {
      closeModal(false);

      const file = await createDailyReportFile(format);

      if (!file) return;

      pendingDailyReportFile = file;

      await sendDailyReport(destination);

    } catch (error) {
      console.error("Gagal membuat laporan:", error);

      showRukunToast(
        "Gagal membuat laporan",
        error.message || "Silakan coba kembali.",
        "error"
      );
    }

    return;
  }

  // =======================================================
  // SIMPAN JIMPITAN
  // =======================================================
  const saveJimpitanButton = event.target.closest("#saveJimpitan");

  if (saveJimpitanButton) {
    await saveJimpitan();
    return;
  }

  const cancelJimpitanButton = event.target.closest("#cancelJimpitan");

  if (cancelJimpitanButton) {
    pendingJimpitan = null;

    const form = $("jimpitanForm");
    if (form) form.hidden = true;

    setScanMessage("Pencatatan jimpitan dibatalkan.", "warning");
    return;
  }

  // =======================================================
  // EDIT DATA PENGURUS
  // =======================================================
  const editPengurusBtn = event.target.closest(
    "[data-edit-pengurus]"
  );

  if (editPengurusBtn) {
    const pengurusId = editPengurusBtn.dataset.editPengurus;

    openModal("pengurus", pengurusId);
    return;
  }

  // =======================================================
  // HAPUS DATA PENGURUS
  // =======================================================
  const deletePengurusBtn = event.target.closest(
    "[data-delete-pengurus]"
  );

  if (deletePengurusBtn) {
    const pengurusId = deletePengurusBtn.dataset.deletePengurus;

    deleteRecord("pengurus", pengurusId);
    return;
  }

  // =======================================================
  // NAVIGASI HALAMAN
  // =======================================================
  const pageButton = event.target.closest("[data-page]");

  if (pageButton) {
    renderPage(pageButton.dataset.page);
    $("sidebar")?.classList.remove("open");
    return;
  }

  // =======================================================
  // BUKA MODAL
  // =======================================================
  const modalButton = event.target.closest("[data-modal]");

  if (modalButton) {
    openModal(modalButton.dataset.modal);
    return;
  }

  // =======================================================
  // EDIT DATA
  // =======================================================
  const editButton = event.target.closest("[data-edit]");

  if (editButton) {
    if (editButton.dataset.edit === "resident" && state.user?.role !== "admin") return;
    openModal(
      editButton.dataset.edit,
      editButton.dataset.id
    );
    return;
  }

  // =======================================================
  // HAPUS DATA
  // =======================================================
  const deleteButton = event.target.closest("[data-delete]");

  if (deleteButton) {
    if (deleteButton.dataset.delete === "resident" && state.user?.role !== "admin") return;
    deleteRecord(
      deleteButton.dataset.delete,
      deleteButton.dataset.id
    );
    return;
  }

  // =======================================================
  // TUTUP MODAL
  // =======================================================
  if (event.target.closest("[data-close-modal]")) {
    closeModal();
    return;
  }

  // =======================================================
  // CETAK QR
  // =======================================================
  const printOne = event.target.closest("[data-print-one]");

  if (printOne) {
    printQr([printOne.dataset.printOne]);
    return;
  }

  if (event.target.closest("[data-print-all]")) {
    printQr(state.db.houses.map((house) => house.id));
    return;
  }

  // =======================================================
  // SETORKAN OTOMATIS TOTAL JIMPITAN HARI INI
  // =======================================================
  const submitDailyDepositButton = event.target.closest("[data-submit-daily-deposit]");
  if (submitDailyDepositButton) {
    await submitDailyJimpitan(submitDailyDepositButton.dataset.submitDailyDeposit);
    return;
  }

  // =======================================================
  // HAPUS SETORAN MILIK PETUGAS
  // =======================================================
  const deleteOwnDepositButton = event.target.closest("[data-delete-own-deposit]");
  if (deleteOwnDepositButton) {
    await deleteOwnDeposit(deleteOwnDepositButton.dataset.deleteOwnDeposit);
    return;
  }

  // =======================================================
  // HAPUS RIWAYAT PENYERAHAN
  // =======================================================
  const deleteDepositButton = event.target.closest(
    "[data-delete-deposit]"
  );

  if (deleteDepositButton) {
    deleteDepositHistory(
      deleteDepositButton.dataset.deleteDeposit
    );

    return;
  }

  // =======================================================
  // EDIT RIWAYAT KUNJUNGAN
  // =======================================================
  const editVisitButton = event.target.closest("[data-edit-visit]");

  if (editVisitButton) {
    const visitId = editVisitButton.dataset.editVisit;

    openModal("visit", visitId);
    return;
  }

  // =======================================================
  // HAPUS RIWAYAT KUNJUNGAN
  // =======================================================
 const deleteVisitButton = event.target.closest("[data-delete-visit]");
  if (deleteVisitButton) {
    const visitId = deleteVisitButton.dataset.deleteVisit;

    deleteVisitRecord(visitId);
    return;
  }

  // =======================================================
// VERIFIKASI SETORAN JIMPITAN BERDASARKAN TANGGAL
// =======================================================

const confirmDayButton = event.target.closest(
  "[data-confirm-day]"
);

if (confirmDayButton) {
  if (state.user?.role !== "pengurus") {
    showRukunToast(
      "Akses ditolak",
      "Hanya Pengurus yang dapat memverifikasi setoran.",
      "warning"
    );
    return;
  }

  const dateKey = confirmDayButton.dataset.confirmDay;
  const managerRegions = getPengurusWilayahTugas();
  if (!managerRegions.length) {
    showRukunToast("Wilayah belum diatur", "Hubungi Admin untuk menetapkan wilayah tugas akun Pengurus ini.", "warning");
    return;
  }

  const payments = (state.db.payments || []).filter(payment => {
    const paymentDate =
      payment.paymentDate ||
      payment.createdAt?.slice(0, 10);

    return (
      paymentDate === dateKey &&
      getPengurusWilayahTugas().includes(normalizeRT(payment.wilayah)) &&
      isPendingManagerVerification(payment)
    );
  });

  if (!payments.length) {
    showRukunToast(
      "Tidak ada setoran",
      "Tidak ditemukan setoran yang menunggu verifikasi pada tanggal tersebut.",
      "warning"
    );
    return;
  }

  const total = payments.reduce(
    (sum, payment) =>
      sum + Number(payment.amount || 0),
    0
  );

  const confirmed = await showRukunConfirm(
    "Verifikasi Setoran Harian",
    `Verifikasi ${payments.length} rumah dengan total ${rupiah(total)} pada tanggal ${formatDate(dateKey + "T00:00:00")}?`,
    "Ya, Verifikasi"
  );

  if (!confirmed) return;

  try {
    const managerProfile = (state.db.users || []).find(user =>
  String(user.uid || user.id) === String(state.user.uid)
);

const managerName = String(
  state.user?.name ||
  state.user?.displayName ||
  state.user?.email ||
  "Nama tidak tersedia"
).trim();

const now = new Date().toISOString();
const updates = {};

payments.forEach(payment => {
  updates[`payments/${payment.id}/status`] = "terverifikasi";
  updates[`payments/${payment.id}/managerConfirmed`] = true;
  updates[`payments/${payment.id}/managerConfirmedAt`] = now;
  updates[`payments/${payment.id}/managerConfirmedBy`] = state.user.uid;
  updates[`payments/${payment.id}/managerConfirmedName`] = managerName;
});

    // Simpan seluruh konfirmasi sekaligus ke Firebase
    await update(ref(database), updates);

    await loadFirebaseData();

    renderPage("Verifikasi Setoran");

    showRukunToast(
      "Verifikasi berhasil",
      `${payments.length} rumah dengan total ${rupiah(total)} berhasil diverifikasi.`,
      "success"
    );

  } catch (error) {
    console.error("Verifikasi setoran gagal:", error);

    showRukunToast(
      "Verifikasi gagal",
      error.message || "Periksa koneksi dan Firebase Security Rules.",
      "error"
    );
  }

  return;
}
  // =======================================================
  // PERSETUJUAN AKUN
  // =======================================================
  const approveButton = event.target.closest("[data-approve-user]");

  if (approveButton) {
    approveAccount(approveButton.dataset.approveUser);
    return;
  }

  // =======================================================
  // PENOLAKAN AKUN
  // =======================================================
  const rejectButton = event.target.closest("[data-reject-user]");

  if (rejectButton) {
    rejectAccount(rejectButton.dataset.rejectUser);
    return;
  }

});


// =========================================================
// SUBMIT FORM
// =========================================================
document.addEventListener("submit", async (event) => {

  if (event.target.id === "dataForm") {
    event.preventDefault();

    await saveModal(event.target);
  }

});


// =========================================================
// PENCARIAN
// =========================================================
document.addEventListener("change", (event) => {
  if (event.target.id === "jimpitanHistoryDate") {
    selectedJimpitanHistoryDate = event.target.value || "";
    renderPage("Riwayat Jimpitan");
  }

  if (event.target.id === "verificationHistoryDate") {
    selectedVerificationHistoryDate = event.target.value || "";
    renderPage("Riwayat Verifikasi");
  }
});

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

// =========================================================
// TUTUP MODAL DENGAN ESCAPE
// =========================================================
document.addEventListener("keydown", (event) => {

  if (event.key === "Escape") {
    closeModal();
  }

});

// =========================================================
// EKSPOR SEMUA TABEL MENU KE EXCEL
// =========================================================
function exportCurrentPageToExcel(page) {
  if (typeof XLSX === "undefined") {
    showRukunToast(
      "Library Excel belum berhasil dimuat.",
      "error"
    );
    return;
  }

  const content = $("pageContent");

  if (!content) return;

  const tables = content.querySelectorAll("table");

  if (!tables.length) {
    showRukunToast(
      "Tidak ada tabel data pada menu ini.",
      "warning"
    );
    return;
  }

  const workbook = XLSX.utils.book_new();

  let exportedCount = 0;

  tables.forEach((tableElement, index) => {
    const rows = Array.from(
      tableElement.querySelectorAll("tr")
    );

    if (!rows.length) return;

    const excelData = [];
    const headerRow =
      tableElement.querySelector("thead tr") ||
      rows.find((row) => row.querySelector("th"));

    const headerCells = headerRow
      ? Array.from(headerRow.querySelectorAll("th, td"))
      : [];

    const excludedIndexes = headerCells
      .map((cell, index) => ({
        index,
        name: cell.innerText.trim().toLowerCase()
      }))
      .filter((item) =>
        ["aksi", "action"].includes(item.name)
      )
      .map((item) => item.index);

    rows.forEach((row) => {
      const cells = Array.from(
        row.querySelectorAll("th, td")
      );

      const values = cells
        .filter((cell, index) =>
          !excludedIndexes.includes(index)
        )
        .map((cell) => cell.innerText.trim());

      if (values.length && values.some(Boolean)) {
        excelData.push(values);
      }
    });

    if (!excelData.length) return;

    const worksheet = XLSX.utils.aoa_to_sheet(excelData);

    worksheet["!cols"] = excelData[0].map((_, colIndex) => {
      const maxLength = Math.max(
        ...excelData.map((row) =>
          String(row[colIndex] || "").length
        ),
        12
      );

      return {
        wch: Math.min(maxLength + 3, 40)
      };
    });

    const heading = tableElement
      .closest(".panel")
      ?.querySelector("h3")
      ?.innerText
      ?.trim();

    const sheetName = (
      heading || `Data ${index + 1}`
    )
      .replace(/[\\/?*[\]:]/g, "")
      .substring(0, 31);

    XLSX.utils.book_append_sheet(
      workbook,
      worksheet,
      sheetName || `Data ${index + 1}`
    );

    exportedCount++;
  });

  if (!exportedCount) {
    showRukunToast(
      "Tabel belum memiliki data untuk diekspor.",
      "warning"
    );
    return;
  }

  const safeFilename = page
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "_");

  XLSX.writeFile(
    workbook,
    `RUKUN_${safeFilename}.xlsx`
  );

  showRukunToast(
    "Data berhasil diekspor ke Excel.",
    "success"
  );
}

  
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

  showAppLoading("Sedang memverifikasi akun...");

  try {
    await signInWithEmailAndPassword(auth, email, password);

  } catch (error) {
    hideAppLoading();

    // Tampilkan pesan kesalahan login
    showLoginMessage("Email atau password tidak valid.");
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
  name: String(
    profile.name ||
    profile.displayName ||
    firebaseUser.displayName ||
    firebaseUser.email ||
    "Pengurus"
  ).trim(),
  displayName: String(
    profile.displayName ||
    profile.name ||
    firebaseUser.displayName ||
    ""
  ).trim(),
  role,
  roleName: ROLE_INFO[role].name,
  houseId: profile.houseId || "",
  wilayah: normalizeRT(
    Array.isArray(profile.wilayahTugas) && profile.wilayahTugas.length
      ? profile.wilayahTugas[0]
      : (profile.wilayahTugas || profile.wilayah)
  ),
  wilayahTugas: Array.isArray(profile.wilayahTugas) && profile.wilayahTugas.length
    ? profile.wilayahTugas.map(normalizeRT).filter(Boolean)
    : (profile.wilayahTugas || profile.wilayah ? [normalizeRT(profile.wilayahTugas || profile.wilayah)].filter(Boolean) : [])
};
}

async function initializeAuthentication() {
  try {
    await setPersistence(auth, browserLocalPersistence);

    onAuthStateChanged(auth, async (firebaseUser) => {
      if (registrationInProgress) return;

      if (!firebaseUser) {
        state.user = null;

        // Hentikan auto-refresh.
        if (autoRefreshTimer) {
          clearInterval(autoRefreshTimer);
          autoRefreshTimer = null;
        }

        $("app")?.classList.add("hidden");
        $("loginPage")?.classList.remove("hidden");

        hideAppLoading();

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

  // Tampilkan / sembunyikan password
  if (togglePassword && password) {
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
  }

  // ==============================
  // TOGGLE SIDEBAR
  // ==============================  
    const menuToggle = $("menuToggle");
    const app = $("app");

    if (menuToggle && app) {
      const updateSidebarButton = () => {
        const collapsed = app.classList.contains("sidebar-collapsed");

        menuToggle.textContent = collapsed ? ">>" : "<<";
        menuToggle.title = collapsed ? "Buka sidebar" : "Lipat sidebar";
        menuToggle.setAttribute(
          "aria-label",
          collapsed ? "Buka sidebar" : "Lipat sidebar"
        );
      };

      updateSidebarButton();

      menuToggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();

        app.classList.toggle("sidebar-collapsed");

        updateSidebarButton();
      });
    }

    // =====================================
    // MOBILE SIDEBAR RUKUN
    // =====================================
    const mobileMenuToggle = $("mobileMenuToggle");
    const sidebarBackdrop = $("sidebarBackdrop");
    const sideNav = $("sideNav");

    if (mobileMenuToggle && sidebarBackdrop && app) {

      mobileMenuToggle.onclick = function (event) {
        event.preventDefault();
        event.stopPropagation();

        app.classList.remove("sidebar-collapsed");
        app.classList.add("mobile-sidebar-open");
      };

      sidebarBackdrop.onclick = function () {
        app.classList.remove("mobile-sidebar-open");
      };

      if (sideNav) {
        sideNav.onclick = function (event) {
          if (event.target.closest(".nav-item")) {
            app.classList.remove("mobile-sidebar-open");
          }
        };
      }
    }

  // ==============================
  // LOGOUT
  // ==============================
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

    function exportToExcel(data, filename, sheetName = "Data") {
      if (!data || data.length === 0) {
        showRukunToast("Tidak ada data untuk diekspor.", "warning");
        return;
      }

      if (typeof XLSX === "undefined") {
        showRukunToast("Library Excel belum berhasil dimuat.", "error");
        return;
      }

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();

      XLSX.utils.book_append_sheet(
        workbook,
        worksheet,
        sheetName
      );

      XLSX.writeFile(
        workbook,
        `${filename}.xlsx`
      );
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

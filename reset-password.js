
import {
  getAuth,
  verifyPasswordResetCode,
  confirmPasswordReset
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  initializeApp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";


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

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);


const resetForm = document.getElementById("resetForm");
const resetTitle = document.getElementById("resetTitle");
const resetDescription = document.getElementById("resetDescription");
const resetMessage = document.getElementById("resetMessage");
const resetSubmit = document.getElementById("resetSubmit");

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode");
const oobCode = params.get("oobCode");

function showResetMessage(message, type = "error") {
  resetMessage.textContent = message;
  resetMessage.className = `reset-message ${type}`;
  resetMessage.hidden = false;
}

async function checkResetLink() {
  if (mode !== "resetPassword" || !oobCode) {
    resetTitle.textContent = "Link Reset Tidak Valid";
    resetDescription.textContent =
      "Halaman ini hanya dapat dibuka melalui link reset password yang dikirim ke email kamu.";

    showResetMessage(
      "Silakan kembali ke halaman login dan minta link reset password yang baru."
    );

    return;
  }

  try {
    await verifyPasswordResetCode(auth, oobCode);

    resetTitle.textContent = "Ganti Password";
    resetDescription.textContent =
      "Buat password baru yang aman untuk akun RUKUN kamu.";

    resetForm.hidden = false;
  } catch (error) {
    resetTitle.textContent = "Link Reset Tidak Valid";
    resetDescription.textContent =
      "Link reset password tidak dapat digunakan.";

    showResetMessage(
      "Link mungkin sudah kedaluwarsa atau pernah digunakan. Silakan minta link baru."
    );
  }
}

resetForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const newPassword =
    document.getElementById("newPassword").value;

  const confirmPassword =
    document.getElementById("confirmPassword").value;

  if (newPassword.length < 6) {
    showResetMessage("Password minimal 6 karakter.");
    return;
  }

  if (newPassword !== confirmPassword) {
    showResetMessage("Konfirmasi password tidak cocok.");
    return;
  }

  resetSubmit.disabled = true;
  resetSubmit.textContent = "Menyimpan password...";

  try {
    await confirmPasswordReset(auth, oobCode, newPassword);

    resetForm.hidden = true;
    resetTitle.textContent = "Password Berhasil Diganti";
    resetDescription.textContent =
      "Password akun RUKUN kamu sudah diperbarui.";

    showResetMessage(
      "Silakan login kembali menggunakan password baru.",
      "success"
    );
  } catch (error) {
    showResetMessage(
      "Gagal mengganti password. Link mungkin sudah tidak valid."
    );
  } finally {
    resetSubmit.disabled = false;
    resetSubmit.textContent = "Simpan Password Baru";
  }
});

checkResetLink();


form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!validCode) return;

  const newPassword =
    document.getElementById("newPassword").value;

  const confirmPassword =
    document.getElementById("confirmPassword").value;

  const button =
    document.getElementById("resetPasswordButton");

  if (newPassword.length < 6) {
    showMessage(
      "Password minimal 6 karakter.",
      "error"
    );
    return;
  }

  if (newPassword !== confirmPassword) {
    showMessage(
      "Konfirmasi password tidak sama.",
      "error"
    );
    return;
  }

  button.disabled = true;
  button.textContent = "Menyimpan...";

  try {
    await confirmPasswordReset(
      auth,
      oobCode,
      newPassword
    );

    validCode = false;
    form.hidden = true;

    showMessage(
      "Password berhasil diperbarui. Silakan login menggunakan password baru.",
      "success"
    );

    backLogin.hidden = false;
  } catch (error) {
    console.error(error);

    showMessage(
      "Gagal mengganti password. Link mungkin sudah digunakan atau kedaluwarsa.",
      "error"
    );
  } finally {
    button.disabled = false;
    button.textContent = "Simpan Password Baru";
  }
});

checkResetLink();

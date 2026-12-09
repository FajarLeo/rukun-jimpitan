
// Firebase Authentication
import {
  initializeApp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getAuth,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";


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

// Elemen halaman
const forgotForm = document.getElementById("forgotForm");
const emailInput = document.getElementById("email");
const sendButton = document.getElementById("sendButton");
const buttonText = document.getElementById("buttonText");
const messageBox = document.getElementById("message");

// Tampilkan pesan
function showMessage(message, type) {
  messageBox.textContent = message;
  messageBox.className = `message ${type}`;
  messageBox.hidden = false;
}

// Kirim email reset password
forgotForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = emailInput.value.trim();

  if (!email) {
    showMessage("Masukkan email akun RUKUN terlebih dahulu.", "error");
    return;
  }

  sendButton.disabled = true;
  buttonText.textContent = "Mengirim link...";

  messageBox.hidden = true;

  try {
    const actionCodeSettings = {
      url: "https://fajarleo.github.io/rukun-jimpitan/reset-password.html",
      handleCodeInApp: false
    };

    await sendPasswordResetEmail(
      auth,
      email,
      actionCodeSettings
    );

    showMessage(
      "Permintaan reset password berhasil diproses. Jika email terdaftar, link reset akan dikirim ke email tersebut. Periksa Inbox atau folder Spam.",
      "success"
    );

    emailInput.value = "";

  } catch (error) {
    console.error("Reset password error:", error.code, error.message);

    if (error.code === "auth/invalid-email") {
      showMessage("Format email tidak valid.", "error");
    } else if (error.code === "auth/too-many-requests") {
      showMessage(
        "Terlalu banyak permintaan. Silakan coba lagi nanti.",
        "error"
      );
    } else {
      showMessage(
        "Gagal mengirim link reset password. Periksa konfigurasi Firebase dan coba kembali.",
        "error"
      );
    }

  } finally {
    sendButton.disabled = false;
    buttonText.textContent = "Kirim Link Reset";
  }
});

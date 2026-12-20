```javascript
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, setPersistence, browserLocalPersistence, browserSessionPersistence,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged,
  signOut, updatePassword
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection,
  getDocs, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyB9b5gKyo7USe2Gr0P6ED7m0To3YZJNJc0",
  authDomain: "dit-study-test.firebaseapp.com",
  projectId: "dit-study-test",
  storageBucket: "dit-study-test.firebasestorage.app",
  messagingSenderId: "467048384053",
  appId: "1:467048384053:web:c7c3da0bcb62e236d0d37c"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const USER_DOMAIN = "dit-study-test.firebaseapp.com";
const FILES_API = "https://dit-study-files-api.newaccopbr03.workers.dev";

async function workerRequest(path, options = {}) {
  if (!auth.currentUser) throw new Error("Please log in first.");

  const idToken = await auth.currentUser.getIdToken();
  const headers = new Headers(options.headers || {});

  headers.set("Authorization", `Bearer ${idToken}`);

  return fetch(`${FILES_API}${path}`, {
    ...options,
    headers
  });
}

async function uploadPrivateFile(file) {
  const form = new FormData();
  form.append("file", file);

  const response = await workerRequest("/files", {
    method: "POST",
    body: form
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.error || `Upload failed (${response.status}).`);
  }

  return result;
}

async function deletePrivateFile(fileId) {
  if (!fileId) return;

  const response = await workerRequest(
    `/files/${encodeURIComponent(fileId)}`,
    { method: "DELETE" }
  );

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.error || `File deletion failed (${response.status}).`);
  }
}

async function downloadPrivateFile(fileId, fileName) {
  const response = await workerRequest(
    `/files/${encodeURIComponent(fileId)}`
  );

  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `Download failed (${response.status}).`);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fileName || "DIT-STUDY-attachment";

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
}

/* =========================================
   PROFILE PICTURE SYSTEM
========================================= */

const publicProfileCache = new Map();
const profilePhotoUrls = new Map();

async function getProfilePhotoUrl(fileId) {
  if (!fileId) return "";

  if (profilePhotoUrls.has(fileId)) {
    return profilePhotoUrls.get(fileId);
  }

  const response = await workerRequest(
    `/files/${encodeURIComponent(fileId)}`
  );

  if (!response.ok) {
    throw new Error("Unable to load profile picture.");
  }

  const blob = await response.blob();

  if (!blob.type.startsWith("image/")) {
    throw new Error("Profile file is not a valid image.");
  }

  const url = URL.createObjectURL(blob);
  profilePhotoUrls.set(fileId, url);

  return url;
}

function clearProfilePhotoCache(fileId) {
  if (!fileId || !profilePhotoUrls.has(fileId)) return;

  URL.revokeObjectURL(profilePhotoUrls.get(fileId));
  profilePhotoUrls.delete(fileId);
}

async function loadPublicProfile(uid) {
  if (publicProfileCache.has(uid)) {
    return publicProfileCache.get(uid);
  }

  const snap = await getDoc(doc(db, "publicProfiles", uid));

  const profile = snap.exists()
    ? snap.data()
    : {
        uid,
        username: "Student",
        displayName: "Student",
        photoFileId: ""
      };

  publicProfileCache.set(uid, profile);

  return profile;
}

function avatarMarkup(
  profile,
  fallback = "S",
  className = "student-avatar"
) {
  const name =
    profile?.displayName ||
    profile?.username ||
    fallback;

  const fileId = profile?.photoFileId || "";
  const photoUrl = fileId
    ? profilePhotoUrls.get(fileId)
    : "";

  return photoUrl
    ? `<img
        class="${className}"
        src="${safe(photoUrl)}"
        alt="${safe(name)}"
      >`
    : `<span class="${className} avatar-fallback">
        ${safe(name[0]?.toUpperCase() || fallback)}
      </span>`;
}

function renderTopAvatar() {
  const button = $("#avatarBtn");

  if (!button || !current) return;

  const name =
    current.displayName ||
    current.username ||
    "Student";

  button.innerHTML = avatarMarkup(
    current,
    name[0]?.toUpperCase() || "S",
    "top-avatar-image"
  );

  button.title = name;
}

async function updateHeaderAvatar() {
  if (!current) return;

  renderTopAvatar();

  if (!current.photoFileId) return;

  try {
    await getProfilePhotoUrl(current.photoFileId);
    renderTopAvatar();
  } catch (error) {
    console.warn("Unable to load header avatar:", error);
  }
}

async function prepareItemProfiles(items) {
  const ownerIds = [
    ...new Set(items.map(item => item.ownerUid).filter(Boolean))
  ];

  await Promise.all(ownerIds.map(async uid => {
    try {
      const profile = await loadPublicProfile(uid);

      if (profile.photoFileId) {
        await getProfilePhotoUrl(profile.photoFileId);
      }
    } catch (error) {
      console.warn("Unable to load student profile:", uid, error);
    }
  }));
}

/* =========================================
   APP STATE
========================================= */

let current = null;
let registrationInProgress = false;
let authMode = "login";
let page = "dashboard";

let contentFilter = {
  q: "",
  sort: "newest"
};

let userBookmarks = new Set();
let currentItems = [];
let currentAnnouncements = [];
let clockTimer = null;
let profilePreviewUrl = "";

let prefs = JSON.parse(
  localStorage.getItem("ditStudyPrefs") ||
  '{"theme":"dark","lang":"en"}'
);

/* =========================================
   TRANSLATIONS
========================================= */

const tr = {
  en: {
    dashboard: "Dashboard",
    homework: "Homework",
    notes: "Notes",
    resources: "Resources",
    welcome: "Welcome to DIT STUDENT HUB",
    welcomeText: "Your learning space is ready. Choose where you want to start.",
    quick: "Quick access",
    emptyTitle: "Nothing here yet",
    emptyText: "This space is empty. New content will appear here when it is shared.",
    search: "Search title or subject...",
    newest: "Newest first",
    oldest: "Oldest first",
    az: "A–Z",
    add: "Create new",
    title: "Title",
    description: "Description",
    save: "Save",
    cancel: "Cancel",
    profile: "Profile",
    settings: "Account Settings",
    logout: "Logout",
    admin: "Admin Dashboard",
    announcements: "Announcements",
    noAnnouncements: "No announcements yet.",
    date: "Malaysia time",
    public: "Shared with all students",
    login: "Login",
    register: "Register"
  },

  bm: {
    dashboard: "Dashboard",
    homework: "Kerja Rumah",
    notes: "Nota",
    resources: "Sumber",
    welcome: "Selamat datang ke DIT STUDENT HUB",
    welcomeText: "Ruang pembelajaran anda sudah sedia. Pilih bahagian untuk bermula.",
    quick: "Akses pantas",
    emptyTitle: "Belum ada kandungan",
    emptyText: "Ruang ini masih kosong. Kandungan akan muncul apabila dikongsi.",
    search: "Cari tajuk atau subjek...",
    newest: "Terbaharu",
    oldest: "Terlama",
    az: "A–Z",
    add: "Cipta baharu",
    title: "Tajuk",
    description: "Penerangan",
    save: "Simpan",
    cancel: "Batal",
    profile: "Profil",
    settings: "Tetapan Akaun",
    logout: "Log keluar",
    admin: "Admin Dashboard",
    announcements: "Pengumuman",
    noAnnouncements: "Belum ada pengumuman.",
    date: "Waktu Malaysia",
    public: "Dikongsi dengan semua pelajar",
    login: "Log masuk",
    register: "Daftar"
  }
};

const t = k => (tr[prefs.lang] || tr.en)[k] || k;

const safe = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

const usernameKey = s => s.trim().toLowerCase();
const authEmail = s => `${usernameKey(s)}@${USER_DOMAIN}`;

/* =========================================
   GENERAL UI
========================================= */

function toast(message) {
  const el = $("#toast");
  if (!el) return;

  el.textContent = message;
  el.classList.add("show");

  setTimeout(() => el.classList.remove("show"), 2800);
}

function applyTheme() {
  document.body.classList.toggle("light", prefs.theme === "light");

  if ($("#langBtn")) {
    $("#langBtn").textContent =
      prefs.lang === "en" ? "BM" : "EN";
  }
}

function savePrefs() {
  localStorage.setItem("ditStudyPrefs", JSON.stringify(prefs));
  applyTheme();
}

function showModal(title, html) {
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = html;
  $("#modalBackdrop").classList.remove("hidden");
}

function closeModal() {
  $("#modalBackdrop").classList.add("hidden");

  if (profilePreviewUrl) {
    URL.revokeObjectURL(profilePreviewUrl);
    profilePreviewUrl = "";
  }
}

$("#modalClose").onclick = closeModal;

$("#modalBackdrop").onclick = e => {
  if (e.target.id === "modalBackdrop") closeModal();
};

/* =========================================
   LOGIN / REGISTER
========================================= */

function setAuthMode(mode) {
  authMode = mode;

  $("#loginTab").classList.toggle("active", mode === "login");
  $("#registerTab").classList.toggle("active", mode === "register");

  $("#authSubmit").textContent = t(mode);

  $("#rememberRow").classList.toggle(
    "hidden",
    mode !== "login"
  );

  $("#authHint").textContent = mode === "login"
    ? "New here? Register with a username and password."
    : "Already have an account? Choose Login.";

  $("#authPassword").autocomplete =
    mode === "login" ? "current-password" : "new-password";
}

$("#loginTab").onclick = () => setAuthMode("login");
$("#registerTab").onclick = () => setAuthMode("register");

function explainAuthError(error) {
  const code = error?.code || "";

  const messages = {
    "auth/invalid-credential": "Incorrect username or password.",
    "auth/email-already-in-use": "This username is already registered.",
    "auth/weak-password": "Password must contain at least 6 characters.",
    "auth/invalid-email": "Username format is not supported. Use letters, numbers and underscore.",
    "auth/network-request-failed": "Network error. Check your internet connection.",
    "auth/too-many-requests": "Too many attempts. Please wait and try again.",
    "permission-denied": "Firestore permission denied. Check your Security Rules."
  };

  toast(
    messages[code] ||
    error?.message ||
    "Something went wrong. Please try again."
  );
}

$("#authForm").onsubmit = async e => {
  e.preventDefault();

  const username = $("#authUsername").value.trim();
  const password = $("#authPassword").value;
  const key = usernameKey(username);

  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    return toast(
      "Username must be 3–24 characters using letters, numbers or underscore."
    );
  }

  if (password.length < 6) {
    return toast("Password must contain at least 6 characters.");
  }

  $("#authSubmit").disabled = true;

  try {
    const email = authEmail(username);

    if (authMode === "register") {
      const usernameRef = doc(db, "usernames", key);
      const existing = await getDoc(usernameRef);

      if (existing.exists()) {
        return toast("Username already exists. Choose another one.");
      }

      await setPersistence(auth, browserLocalPersistence);

      registrationInProgress = true;

      try {
        const credential =
          await createUserWithEmailAndPassword(auth, email, password);

        await setDoc(doc(db, "users", credential.user.uid), {
          displayName: username,
          username,
          createdAt: serverTimestamp()
        });

        await setDoc(usernameRef, {
          username,
          uid: credential.user.uid
        });

        await signOut(auth);

        registrationInProgress = false;

        setAuthMode("login");
        $("#authForm").reset();
        $("#authUsername").value = username;

        toast("Account created successfully. Please log in.");
      } catch (err) {
        registrationInProgress = false;
        throw err;
      }

    } else {
      const usernameRef =
        await getDoc(doc(db, "usernames", key));

      if (!usernameRef.exists()) {
        return toast("Username not found. Please check your spelling.");
      }

      const mappedUid = usernameRef.data().uid;

      await setPersistence(
        auth,
        $("#rememberMe").checked
          ? browserLocalPersistence
          : browserSessionPersistence
      );

      const credential =
        await signInWithEmailAndPassword(auth, email, password);

      if (credential.user.uid !== mappedUid) {
        await signOut(auth);

        throw new Error(
          "Username mapping does not match this account. Contact the administrator."
        );
      }

      toast("Login successful.");
    }

  } catch (error) {
    explainAuthError(error);

  } finally {
    $("#authSubmit").disabled = false;
  }
};

$("#forgotBtn").onclick = () => toast(
  "Username-based accounts use internal email aliases. Ask the administrator for account recovery; do not share your password."
);

/* =========================================
   LOAD USER PROFILE
========================================= */

async function loadProfile(user) {
  const userSnap = await getDoc(
    doc(db, "users", user.uid)
  );

  let userData;

  if (userSnap.exists()) {
    userData = userSnap.data();

  } else {
    const username =
      user.email?.split("@")[0] || "student";

    userData = {
      displayName: username,
      username,
      createdAt: serverTimestamp()
    };

    await setDoc(
      doc(db, "users", user.uid),
      userData
    );
  }

  const username =
    userData.username ||
    userData.displayName ||
    "Student";

  const publicSnap = await getDoc(
    doc(db, "publicProfiles", user.uid)
  );

  const publicData = publicSnap.exists()
    ? publicSnap.data()
    : {};

  const displayName =
    publicData.displayName ||
    userData.displayName ||
    username;

  const photoFileId =
    publicData.photoFileId || "";

  const profile = {
    uid: user.uid,
    username,
    displayName,
    photoFileId,
    updatedAt: serverTimestamp()
  };

  await setDoc(
    doc(db, "publicProfiles", user.uid),
    profile
  );

  return {
    uid: user.uid,
    username,
    displayName,
    photoFileId,
    role: usernameKey(username) === "anzz"
      ? "admin"
      : "student"
  };
}

/* =========================================
   AUTH STATE
========================================= */

onAuthStateChanged(auth, async user => {
  if (registrationInProgress) return;

  if (!user) {
    current = null;

    $("#appView").classList.add("hidden");
    $("#authView").classList.remove("hidden");

    return;
  }

  try {
    current = await loadProfile(user);

    publicProfileCache.set(current.uid, {
      uid: current.uid,
      username: current.username,
      displayName: current.displayName,
      photoFileId: current.photoFileId
    });

    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");

    await updateHeaderAvatar();

    $("#adminAction").classList.toggle(
      "hidden",
      current.role !== "admin"
    );

    await loadBookmarks();
    render();

  } catch (error) {
    console.error(error);

    toast(
      "Unable to load your profile. Check Firestore Rules."
    );
  }
});

/* =========================================
   BOOKMARKS
========================================= */

async function loadBookmarks() {
  userBookmarks.clear();

  if (!current) return;

  const snap = await getDocs(
    query(
      collection(db, "bookmarks"),
      where("userId", "==", current.uid)
    )
  );

  snap.forEach(d => {
    userBookmarks.add(d.data().itemId);
  });
}

/* =========================================
   NAVIGATION AND LOGOUT
========================================= */

async function logout() {
  await signOut(auth);

  $("#profileMenu").classList.add("hidden");
  $("#authForm").reset();

  setAuthMode("login");
}

$("#logoutBtn").onclick = logout;

$("#avatarBtn").onclick = () => {
  $("#profileMenu").classList.toggle("hidden");
};

document.addEventListener("click", e => {
  if (!e.target.closest(".profile-wrap")) {
    $("#profileMenu").classList.add("hidden");
  }
});

$("#menuBtn").onclick = () => {
  $("#sidebar").classList.toggle("open");
};

$("#themeBtn").onclick = () => {
  prefs.theme =
    prefs.theme === "dark" ? "light" : "dark";

  savePrefs();
};

$("#langBtn").onclick = () => {
  prefs.lang =
    prefs.lang === "en" ? "bm" : "en";

  savePrefs();
  render();
};

$("#profileAction").onclick = openProfile;
$("#settingsAction").onclick = openSettings;
$("#adminAction").onclick = openAdmin;
$("#notificationBtn").onclick = openAnnouncements;

function go(nextPage) {
  page = nextPage;

  contentFilter = {
    q: "",
    sort: "newest"
  };

  $("#sidebar").classList.remove("open");

  render();
}

$$(".nav-item").forEach(button => {
  button.onclick = () => go(button.dataset.page);
});

/* =========================================
   MAIN RENDER
========================================= */

function render() {
  if (!current) return;

  applyTheme();

  $$(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  $("#topTitle").textContent = t(page);

  if (page === "dashboard") {
    renderDashboard();

  } else if (page === "bookmarks") {
    renderBookmarks();

  } else if (
    ["homework", "notes", "resources"].includes(page)
  ) {
    renderItems();

  } else {
    renderDashboard();
  }
}

/* =========================================
   DASHBOARD
========================================= */

function renderDashboard() {
  $("#pageContent").innerHTML = `
    <div class="welcome">
      <div class="eyebrow">DIT STUDENT HUB</div>

      <h1>
        ${t("welcome")}, ${safe(current.displayName || current.username)}.
      </h1>

      <p>${t("welcomeText")}</p>

      <div class="clockline">
        <span>◷</span>
        <span id="clock"></span>
        <span>· ${t("date")}</span>
      </div>
    </div>

    <h2 style="font-size:17px;margin:28px 0 14px">
      ${t("quick")}
    </h2>

    <div class="quick-grid">
      <div class="quick-card" data-go="homework">
        <div class="quick-icon">▤</div>
        <h3>${t("homework")}</h3>
        <p>Open shared homework and assignments.</p>
      </div>

      <div class="quick-card" data-go="notes">
        <div class="quick-icon">▧</div>
        <h3>${t("notes")}</h3>
        <p>Browse study notes.</p>
      </div>

      <div class="quick-card" data-go="resources">
        <div class="quick-icon">↗</div>
        <h3>${t("resources")}</h3>
        <p>Explore useful learning materials.</p>
      </div>
    </div>

    <div style="margin-top:18px">
      <button class="secondary" id="announcementLink">
        ${t("announcements")} →
      </button>
    </div>
  `;

  $$("[data-go]").forEach(el => {
    el.onclick = () => go(el.dataset.go);
  });

  $("#announcementLink").onclick = openAnnouncements;

  updateClock();

  clearInterval(clockTimer);

  clockTimer = setInterval(updateClock, 1000);
}

function updateClock() {
  const el = $("#clock");

  if (!el) return;

  el.textContent = new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    dateStyle: "full",
    timeStyle: "medium"
  }).format(new Date());
}

/* =========================================
   CONTENT
========================================= */

async function fetchItems(type) {
  const snap = await getDocs(collection(db, type));

  const rows = [];

  snap.forEach(d => {
    rows.push({
      id: d.id,
      ...d.data()
    });
  });

  return rows.filter(item =>
    item.visibility !== "private" ||
    item.ownerUid === current.uid ||
    current.role === "admin"
  );
}

async function renderItems() {
  const type = page;

  $("#pageContent").innerHTML = `
    <div class="empty">
      <strong>Loading...</strong>
      Please wait.
    </div>
  `;

  try {
    let items = await fetchItems(type);

    currentItems = items;

    await prepareItemProfiles(items);

    const q = contentFilter.q.toLowerCase();

    items = items.filter(i =>
      `${i.title || ""} ${i.category || ""} ${i.courseCode || ""} ${i.description || ""}`
        .toLowerCase()
        .includes(q)
    );

    items.sort((a, b) =>
      contentFilter.sort === "az"
        ? String(a.title).localeCompare(String(b.title))
        : contentFilter.sort === "oldest"
          ? (a.createdMs || 0) - (b.createdMs || 0)
          : (b.createdMs || 0) - (a.createdMs || 0)
    );

    $("#pageContent").innerHTML = `
      <div class="section-head">
        <h1>${t(type)}</h1>

        <div class="toolbar">
          <input
            id="searchBox"
            placeholder="${t("search")}"
            value="${safe(contentFilter.q)}"
          >

          <select id="sortSelect">
            <option value="newest">${t("newest")}</option>
            <option
              value="oldest"
              ${contentFilter.sort === "oldest" ? "selected" : ""}
            >
              ${t("oldest")}
            </option>
            <option
              value="az"
              ${contentFilter.sort === "az" ? "selected" : ""}
            >
              ${t("az")}
            </option>
          </select>

          <button class="primary" id="addItem">
            ＋ ${t("add")}
          </button>
        </div>
      </div>

      ${
        items.length
          ? `<div class="item-list">
              ${items.map(itemCard).join("")}
            </div>`
          : `<div class="empty">
              <strong>${t("emptyTitle")}</strong>
              ${t("emptyText")}
            </div>`
      }
    `;

    $("#searchBox").oninput = e => {
      contentFilter.q = e.target.value;
      renderItems();
    };

    $("#sortSelect").onchange = e => {
      contentFilter.sort = e.target.value;
      renderItems();
    };

    $("#addItem").onclick = () => openItemEditor();

    $$("[data-open]").forEach(b => {
      b.onclick = () => viewItem(b.dataset.open);
    });

    $$("[data-download]").forEach(b => {
      b.onclick = async () => {
        const item = currentItems.find(
          x => x.id === b.dataset.download
        );

        if (!item) return;

        try {
          b.disabled = true;

          if (item.fileId) {
            await downloadPrivateFile(
              item.fileId,
              item.fileName
            );

          } else if (
            item.fileUrl &&
            /^https?:\/\//i.test(item.fileUrl)
          ) {
            window.open(
              item.fileUrl,
              "_blank",
              "noopener"
            );

          } else {
            toast("No attachment is available.");
          }

        } catch (error) {
          toast(
            error.message ||
            "Unable to download attachment."
          );

        } finally {
          b.disabled = false;
        }
      };
    });

    $$("[data-bookmark]").forEach(b => {
      b.onclick = () => toggleBookmark(b.dataset.bookmark);
    });

    $$("[data-edit]").forEach(b => {
      b.onclick = () => openItemEditor(b.dataset.edit);
    });

    $$("[data-delete]").forEach(b => {
      b.onclick = () => deleteItem(b.dataset.delete);
    });

  } catch (error) {
    console.error(error);

    $("#pageContent").innerHTML = `
      <div class="empty">
        <strong>Unable to load content</strong>
        ${safe(error.message)}
      </div>
    `;
  }
}

/* =========================================
   BOOKMARK PAGE
========================================= */

async function renderBookmarks() {
  const container = $("#pageContent");

  container.innerHTML = `
    <div class="empty">
      <strong>Loading...</strong>
      Please wait.
    </div>
  `;

  try {
    const types = [
      "homework",
      "notes",
      "resources"
    ];

    const results = await Promise.all(
      types.map(type => fetchItems(type))
    );

    const allItems = results.flat();

    const savedItems = allItems.filter(
      item => userBookmarks.has(item.id)
    );

    currentItems = savedItems;

    await prepareItemProfiles(savedItems);

    container.innerHTML = `
      <div class="section-head">
        <h1>Bookmarks</h1>
      </div>

      ${
        savedItems.length
          ? `<div class="item-list">
              ${savedItems.map(itemCard).join("")}
            </div>`
          : `<div class="empty">
              <strong>No bookmarks yet</strong>
              Saved materials will appear here.
            </div>`
      }
    `;

    $$("[data-open]").forEach(button => {
      button.onclick = () => viewItem(button.dataset.open);
    });

    $$("[data-download]").forEach(button => {
      button.onclick = async () => {
        const item = currentItems.find(
          x => x.id === button.dataset.download
        );

        if (!item) return;

        try {
          await downloadPrivateFile(
            item.fileId,
            item.fileName
          );
        } catch (error) {
          toast(error.message);
        }
      };
    });

    $$("[data-bookmark]").forEach(button => {
      button.onclick = () => toggleBookmark(button.dataset.bookmark);
    });

    $$("[data-edit]").forEach(button => {
      button.onclick = () => openItemEditor(button.dataset.edit);
    });

    $$("[data-delete]").forEach(button => {
      button.onclick = () => deleteItem(button.dataset.delete);
    });

  } catch (error) {
    console.error(error);

    container.innerHTML = `
      <div class="empty">
        <strong>Unable to load bookmarks</strong>
        ${safe(error.message)}
      </div>
    `;
  }
}

/* =========================================
   CONTENT CARD WITH STUDENT AVATAR
========================================= */

function itemCard(item) {
  const mine =
    item.ownerUid === current.uid ||
    current.role === "admin";

  const saved = userBookmarks.has(item.id);

  const profile = item.ownerUid
    ? publicProfileCache.get(item.ownerUid)
    : null;

  const ownerName =
    profile?.displayName ||
    profile?.username ||
    item.owner ||
    "Admin";

  const avatar = avatarMarkup(
    profile,
    ownerName[0]?.toUpperCase() || "S",
    "item-owner-avatar"
  );

  return `
    <article class="item-card">

      <h3>${safe(item.title)}</h3>

      <div class="item-meta">
        ${safe(item.category || "General")}
        ${
          item.courseCode
            ? `· ${safe(item.courseCode)}`
            : ""
        }
        · ${
          item.createdMs
            ? new Date(item.createdMs).toLocaleDateString()
            : ""
        }
      </div>

      <div class="item-owner">
        ${avatar}
        <span>${safe(ownerName)}</span>
      </div>

      <p>${safe(item.description || "")}</p>

      ${
        item.fileName
          ? `<div class="item-meta">
              Attachment: ${safe(item.fileName)}
            </div>`
          : ""
      }

      <div class="item-actions">

        <button
          class="small-btn"
          data-open="${safe(item.id)}"
        >
          Open
        </button>

        ${
          item.fileId || item.fileUrl
            ? `<button
                class="small-btn"
                data-download="${safe(item.id)}"
              >
                Download attachment
              </button>`
            : ""
        }

        <button
          class="small-btn"
          data-bookmark="${safe(item.id)}"
        >
          ${saved ? "★ Saved" : "☆ Save"}
        </button>

        ${
          mine
            ? `
              <button
                class="small-btn"
                data-edit="${safe(item.id)}"
              >
                Edit
              </button>

              <button
                class="small-btn"
                data-delete="${safe(item.id)}"
              >
                Delete
              </button>
            `
            : ""
        }

      </div>
    </article>
  `;
}

/* =========================================
   CREATE / EDIT CONTENT
========================================= */

function openItemEditor(id = null) {
  if (!current) {
    return toast("Please log in first.");
  }

  const item = currentItems.find(x => x.id === id);

  if (
    id &&
    (
      !item ||
      (
        item.ownerUid !== current.uid &&
        current.role !== "admin"
      )
    )
  ) {
    return toast("You can only edit your own content.");
  }

  showModal(
    item ? "Edit content" : `Create ${page}`,
    `
      <form id="itemForm">

        <label>${t("title")}</label>
        <input
          class="field"
          name="title"
          required
          maxlength="100"
          value="${safe(item?.title || "")}"
        >

        <label>Subject</label>
        <input
          class="field"
          name="category"
          required
          maxlength="60"
          value="${safe(item?.category || "")}"
          placeholder="e.g. Operating Systems"
        >

        <label>Course Code</label>
        <input
          class="field"
          name="courseCode"
          required
          maxlength="30"
          value="${safe(item?.courseCode || "")}"
          placeholder="e.g. DFC10273"
        >

        <label>${t("description")}</label>
        <textarea
          class="field"
          name="description"
          placeholder="Optional — add extra details if needed"
        >${safe(item?.description || "")}</textarea>

        <label>Attachment (image or PDF, maximum 25 MB)</label>

        <input
          class="field"
          type="file"
          name="attachment"
          accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
        >

        <p class="tiny muted" id="uploadStatus">
          ${
            item?.fileName
              ? `Current attachment: ${safe(item.fileName)}. Choose a new file only to replace it.`
              : "Optional. Supported: JPG, PNG, WEBP, GIF and PDF."
          }
        </p>

        <button
          class="primary full"
          id="saveItemButton"
          type="submit"
        >
          ${t("save")}
        </button>

      </form>
    `
  );

  $("#itemForm").onsubmit = async e => {
    e.preventDefault();

    const submitButton = $("#saveItemButton");
    const status = $("#uploadStatus");
    const form = new FormData(e.target);

    const selectedFile =
      $("#itemForm").elements.attachment.files[0] || null;

    const oldFileId = item?.fileId || "";
    const oldFileOwnerUid = item?.fileOwnerUid || "";

    let uploaded = null;

    const payload = {
      title: String(form.get("title") || "").trim(),
      category: String(form.get("category") || "").trim(),
      courseCode: String(form.get("courseCode") || "").trim(),
      description: String(form.get("description") || "").trim(),

      fileId: oldFileId,
      fileUrl: item?.fileUrl || "",
      fileName: item?.fileName || "",
      fileMimeType: item?.fileMimeType || "",
      fileOwnerUid: oldFileOwnerUid,

      visibility: "public",
      owner: item?.owner || current.username,
      ownerUid: item?.ownerUid || current.uid,
      createdMs: item?.createdMs || Date.now()
    };

    try {
      submitButton.disabled = true;

      if (selectedFile) {
        if (selectedFile.size > 25 * 1024 * 1024) {
          throw new Error(
            "The selected file exceeds the 25 MB limit."
          );
        }

        status.textContent =
          "Uploading privately to Google Drive...";

        uploaded = await uploadPrivateFile(selectedFile);

        payload.fileId = uploaded.file_id;
        payload.fileName = uploaded.name;
        payload.fileMimeType = uploaded.mime_type;
        payload.fileOwnerUid = current.uid;
        payload.fileUrl = "";
      }

      if (item) {
        await updateDoc(
          doc(db, page, item.id),
          payload
        );
      } else {
        await setDoc(
          doc(collection(db, page)),
          {
            ...payload,
            createdAt: serverTimestamp()
          }
        );
      }

      if (
        uploaded &&
        oldFileId &&
        oldFileOwnerUid === current.uid
      ) {
        try {
          await deletePrivateFile(oldFileId);
        } catch (deleteError) {
          console.warn(
            "Old attachment could not be deleted:",
            deleteError
          );

          toast(
            "Content saved. The previous attachment may need admin cleanup."
          );
        }
      }

      closeModal();

      toast("Saved to Firebase.");

      renderItems();

    } catch (error) {
      console.error(error);

      if (uploaded?.file_id) {
        try {
          await deletePrivateFile(uploaded.file_id);
        } catch (cleanupError) {
          console.warn("Uploaded file cleanup failed:", cleanupError);
        }
      }

      status.textContent =
        error.message || "Unable to save content.";

      toast(
        error.message || "Unable to save content."
      );

    } finally {
      submitButton.disabled = false;
    }
  };
}

/* =========================================
   VIEW CONTENT
========================================= */

function viewItem(id) {
  const item = currentItems.find(x => x.id === id);

  if (!item) return;

  const attachment = item.fileId
    ? `
      <p>
        <button
          class="secondary"
          id="downloadModalAttachment"
          type="button"
        >
          ${safe(item.fileName || "Download attachment")}
        </button>
      </p>
    `
    : item.fileUrl && /^https?:\/\//i.test(item.fileUrl)
      ? `
        <p>
          <a
            href="${safe(item.fileUrl)}"
            target="_blank"
            rel="noopener noreferrer"
          >
            ${safe(item.fileName || "Open / Download file")}
          </a>
        </p>
      `
      : "";

  showModal(
    item.title,
    `
      <p class="item-meta">
        ${safe(item.category)} · ${safe(item.owner)}
      </p>

      <p>${safe(item.description || "No description.")}</p>

      ${attachment}
    `
  );

  const downloadButton =
    $("#downloadModalAttachment");

  if (downloadButton) {
    downloadButton.onclick = async () => {
      try {
        downloadButton.disabled = true;

        await downloadPrivateFile(
          item.fileId,
          item.fileName
        );

      } catch (error) {
        toast(
          error.message ||
          "Unable to download attachment."
        );

      } finally {
        downloadButton.disabled = false;
      }
    };
  }
}

/* =========================================
   BOOKMARK ACTION
========================================= */

async function toggleBookmark(itemId) {
  const bookmarkId = `${current.uid}_${itemId}`;
  const ref = doc(db, "bookmarks", bookmarkId);

  try {
    if (userBookmarks.has(itemId)) {
      await deleteDoc(ref);
      userBookmarks.delete(itemId);

    } else {
      await setDoc(ref, {
        userId: current.uid,
        itemId,
        createdAt: serverTimestamp()
      });

      userBookmarks.add(itemId);
    }

    if (page === "bookmarks") {
      renderBookmarks();
    } else {
      renderItems();
    }

  } catch (error) {
    explainAuthError(error);
  }
}

/* =========================================
   DELETE CONTENT
========================================= */

function confirmDeleteDialog() {
  return new Promise(resolve => {
    const finish = value => {
      closeModal();

      $("#modalClose").onclick = closeModal;

      $("#modalBackdrop").onclick = e => {
        if (e.target.id === "modalBackdrop") closeModal();
      };

      resolve(value);
    };

    showModal(
      "Confirm deletion",
      `
        <div class="confirm-dialog">

          <div class="confirm-icon">!</div>

          <h3>Delete this content?</h3>

          <p>
            This action cannot be undone.
            The content and its attachment will be permanently deleted.
          </p>

          <div class="confirm-actions">

            <button
              class="secondary"
              id="cancelDelete"
              type="button"
            >
              Cancel
            </button>

            <button
              class="confirm-danger"
              id="confirmDelete"
              type="button"
            >
              Delete permanently
            </button>

          </div>
        </div>
      `
    );

    $("#cancelDelete").onclick = () => finish(false);
    $("#confirmDelete").onclick = () => finish(true);
    $("#modalClose").onclick = () => finish(false);

    $("#modalBackdrop").onclick = e => {
      if (e.target.id === "modalBackdrop") {
        finish(false);
      }
    };
  });
}

async function deleteItem(id) {
  const item = currentItems.find(x => x.id === id);

  if (
    !item ||
    (
      item.ownerUid !== current.uid &&
      current.role !== "admin"
    )
  ) {
    return toast("You can only delete your own content.");
  }

  const confirmed = await confirmDeleteDialog();

  if (!confirmed) return;

  try {
    if (item.fileId) {
      await deletePrivateFile(item.fileId);
    }

    await deleteDoc(doc(db, page, id));

    toast("Content and attachment deleted.");

    renderItems();

  } catch (error) {
    console.error("Delete failed:", error);

    toast(
      error.message ||
      "Unable to delete content."
    );
  }
}

/* =========================================
   PROFILE EDITOR
========================================= */

async function openProfile() {
  if (!current) return;

  try {
    if (current.photoFileId) {
      await getProfilePhotoUrl(current.photoFileId);
    }
  } catch (error) {
    console.warn("Profile image preview unavailable:", error);
  }

  const profile = {
    ...current
  };

  showModal(
    t("profile"),
    `
      <form id="profileForm" class="profile-editor">

        <div class="profile-photo-area">

          <div
            class="profile-photo-preview"
            id="profilePhotoPreview"
          >
            ${avatarMarkup(
              profile,
              profile.displayName?.[0]?.toUpperCase() || "S",
              "profile-preview-image"
            )}
          </div>

          <label for="profilePhotoInput">
            Change profile picture
          </label>

          <input
            class="field"
            type="file"
            id="profilePhotoInput"
            accept="image/jpeg,image/png,image/webp,image/gif"
          >

          <p class="tiny muted">
            JPG, PNG, WEBP or GIF. Maximum 5 MB.
          </p>

        </div>

        <label>Display name</label>

        <input
          class="field"
          type="text"
          name="displayName"
          maxlength="40"
          required
          value="${safe(profile.displayName || profile.username)}"
        >

        <label>Username</label>

        <input
          class="field"
          type="text"
          value="${safe(profile.username)}"
          disabled
        >

        <label>Account type</label>

        <input
          class="field"
          type="text"
          value="${profile.role === "admin" ? "Administrator" : "Student"}"
          disabled
        >

        <button
          class="primary full"
          id="saveProfileButton"
          type="submit"
        >
          Save profile
        </button>

      </form>
    `
  );

  const photoInput = $("#profilePhotoInput");
  const preview = $("#profilePhotoPreview");

  photoInput.onchange = () => {
    const file = photoInput.files[0];

    if (!file) return;

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif"
    ];

    if (!allowedTypes.includes(file.type)) {
      photoInput.value = "";
      return toast("Please select a JPG, PNG, WEBP or GIF image.");
    }

    if (file.size > 5 * 1024 * 1024) {
      photoInput.value = "";
      return toast("Profile picture must not exceed 5 MB.");
    }

    if (profilePreviewUrl) {
      URL.revokeObjectURL(profilePreviewUrl);
    }

    profilePreviewUrl = URL.createObjectURL(file);

    preview.innerHTML = `
      <img
        class="profile-preview-image"
        src="${safe(profilePreviewUrl)}"
        alt="Selected profile picture"
      >
    `;
  };

  $("#profileForm").onsubmit = async e => {
    e.preventDefault();

    const button = $("#saveProfileButton");
    const newDisplayName = String(
      new FormData(e.target).get("displayName") || ""
    ).trim();

    const selectedFile = photoInput.files[0] || null;

    if (!newDisplayName) {
      return toast("Please enter a display name.");
    }

    if (newDisplayName.length > 40) {
      return toast("Display name must not exceed 40 characters.");
    }

    let uploaded = null;

    const oldFileId = current.photoFileId || "";
    let newPhotoFileId = oldFileId;

    try {
      button.disabled = true;
      button.textContent = "Saving...";

      if (selectedFile) {
        if (selectedFile.size > 5 * 1024 * 1024) {
          throw new Error("Profile picture must not exceed 5 MB.");
        }

        uploaded = await uploadPrivateFile(selectedFile);

        newPhotoFileId = uploaded.file_id;

        if (!newPhotoFileId) {
          throw new Error("Upload did not return a file ID.");
        }
      }

      await updateDoc(
        doc(db, "users", current.uid),
        {
          displayName: newDisplayName
        }
      );

      const updatedProfile = {
        uid: current.uid,
        username: current.username,
        displayName: newDisplayName,
        photoFileId: newPhotoFileId,
        updatedAt: serverTimestamp()
      };

      await setDoc(
        doc(db, "publicProfiles", current.uid),
        updatedProfile
      );

      current.displayName = newDisplayName;
      current.photoFileId = newPhotoFileId;

      publicProfileCache.set(
        current.uid,
        updatedProfile
      );

      if (uploaded && oldFileId && oldFileId !== newPhotoFileId) {
        clearProfilePhotoCache(oldFileId);

        try {
          await deletePrivateFile(oldFileId);
        } catch (deleteError) {
          console.warn(
            "Previous profile image could not be deleted:",
            deleteError
          );
        }
      }

      if (uploaded) {
        await getProfilePhotoUrl(newPhotoFileId);
      }

      renderTopAvatar();

      closeModal();

      toast("Profile updated successfully.");

      if (page === "dashboard") {
        renderDashboard();
      } else if (page === "bookmarks") {
        renderBookmarks();
      } else if (
        ["homework", "notes", "resources"].includes(page)
      ) {
        renderItems();
      }

    } catch (error) {
      console.error("Profile update failed:", error);

      if (uploaded?.file_id) {
        try {
          await deletePrivateFile(uploaded.file_id);
        } catch (cleanupError) {
          console.warn(
            "New profile image cleanup failed:",
            cleanupError
          );
        }
      }

      toast(
        error.message ||
        "Unable to update profile."
      );

    } finally {
      if ($("#saveProfileButton")) {
        $("#saveProfileButton").disabled = false;
        $("#saveProfileButton").textContent = "Save profile";
      }
    }
  };
}

/* =========================================
   ACCOUNT SETTINGS
========================================= */

function openSettings() {
  showModal(
    t("settings"),
    `
      <form id="passwordForm">

        <label>New password (minimum 6 characters)</label>

        <input
          class="field"
          type="password"
          name="password"
          minlength="6"
          required
        >

        <button class="primary full">
          Update password
        </button>

        <p class="tiny muted">
          If Firebase says the session is too old,
          log out and sign in again before changing the password.
        </p>

      </form>
    `
  );

  $("#passwordForm").onsubmit = async e => {
    e.preventDefault();

    const password =
      new FormData(e.target).get("password");

    try {
      await updatePassword(
        auth.currentUser,
        password
      );

      closeModal();

      toast("Password updated in Firebase.");

    } catch (error) {
      explainAuthError(error);
    }
  };
}

/* =========================================
   ANNOUNCEMENTS
========================================= */

async function openAnnouncements() {
  try {
    const snap = await getDocs(
      collection(db, "announcements")
    );

    const rows = [];

    snap.forEach(d => {
      rows.push({
        id: d.id,
        ...d.data()
      });
    });

    rows.sort(
      (a, b) => (b.createdMs || 0) - (a.createdMs || 0)
    );

    showModal(
      t("announcements"),
      rows.length
        ? rows.map(a => `
            <div class="notice">
              <b>${safe(a.title)}</b>
              <p>${safe(a.body || "")}</p>
              <small>
                ${
                  a.createdMs
                    ? new Date(a.createdMs).toLocaleString()
                    : ""
                }
              </small>
            </div>
          `).join("")
        : `<div class="empty">${t("noAnnouncements")}</div>`
    );

  } catch (error) {
    explainAuthError(error);
  }
}

/* =========================================
   ADMIN DASHBOARD
========================================= */

async function openAdmin() {
  if (current.role !== "admin") {
    return toast("Admin access only.");
  }

  const counts = {};

  for (const type of [
    "homework",
    "notes",
    "resources"
  ]) {
    const snap = await getDocs(
      collection(db, type)
    );

    counts[type] = snap.size;
  }

  showModal(
    t("admin"),
    `
      <p>
        Admin controls are protected by Firestore Security Rules.
      </p>

      <div class="profile-stats">

        <div class="stat">
          <b>${counts.homework}</b>
          Homework
        </div>

        <div class="stat">
          <b>${counts.notes}</b>
          Notes
        </div>

        <div class="stat">
          <b>${counts.resources}</b>
          Resources
        </div>

      </div>

      <h3>Publish announcement</h3>

      <form id="announcementForm">

        <label>Title</label>
        <input
          class="field"
          name="title"
          required
          maxlength="100"
        >

        <label>Message</label>
        <textarea
          class="field"
          name="body"
          required
        ></textarea>

        <button class="primary full">
          Publish announcement
        </button>

      </form>

      <p class="tiny muted">
        To add homework, notes or resources,
        open the relevant section and choose Create new.
      </p>
    `
  );

  $("#announcementForm").onsubmit = async e => {
    e.preventDefault();

    const f = new FormData(e.target);

    try {
      await setDoc(
        doc(collection(db, "announcements")),
        {
          title: f.get("title").trim(),
          body: f.get("body").trim(),
          createdMs: Date.now(),
          createdAt: serverTimestamp(),
          ownerUid: current.uid
        }
      );

      toast("Announcement published.");

      closeModal();

    } catch (error) {
      explainAuthError(error);
    }
  };
}

/* =========================================
   INITIALISE
========================================= */

applyTheme();
setAuthMode("login");
```

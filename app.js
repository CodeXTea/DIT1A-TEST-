import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, setPersistence, browserLocalPersistence, browserSessionPersistence,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged,
  signOut, updatePassword
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection,
  getDocs, query, where, orderBy, serverTimestamp, onSnapshot, writeBatch, runTransaction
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

// Cloudflare Worker used for private Google Drive attachments.
const FILES_API = "https://dit-study-files-api.newaccopbr03.workers.dev";

async function workerRequest(path, options = {}) {
  if (!auth.currentUser) throw new Error("Please log in first.");
  const idToken = await auth.currentUser.getIdToken();
  const headers = new Headers(options.headers || {});
  headers.set("Authorization", `Bearer ${idToken}`);
  return fetch(`${FILES_API}${path}`, { ...options, headers });
}

async function uploadPrivateFile(file) {
  const form = new FormData();
  form.append("file", file);
  const response = await workerRequest("/files", { method: "POST", body: form });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Upload failed (${response.status}).`);
  return result;
}


async function linkPrivateFile(fileId, collectionName, contentId) {
  if (!fileId || !collectionName || !contentId) return;
  const response = await workerRequest(`/files/${encodeURIComponent(fileId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ collection: collectionName, content_id: contentId })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `File linking failed (${response.status}).`);
}

/* DIT STUDY PROFILE PHOTO + AVATAR SYSTEM */
const publicProfileCache = new Map();
const profilePhotoUrls = new Map();

function avatarRoleClass(profile = {}) {
  if (profile.isBlocked === true || profile.status === "blocked") return "avatar-blocked";
  return profile.role === "admin" ? "avatar-admin" : "avatar-student";
}

function avatarMarkup(profile = {}, fallback = "S", className = "student-avatar") {
  const name = profile.displayName || profile.username || fallback || "Student";
  const photoUrl = profile.photoFileId ? profilePhotoUrls.get(profile.photoFileId) : "";
  const roleClass = avatarRoleClass(profile);
  if (photoUrl) {
    return `<span class="dit-avatar ${safe(className)} ${roleClass}"><img src="${safe(photoUrl)}" alt="${safe(name)}" loading="lazy"></span>`;
  }
  const initial = safe(String(name).trim().charAt(0).toUpperCase() || fallback || "S");
  return `<span class="dit-avatar ${safe(className)} avatar-fallback ${roleClass}" aria-label="${safe(name)}">${initial}</span>`;
}

function renderTopAvatar() {
  const button = $("#avatarBtn");
  if (!button || !current) return;
  button.innerHTML = avatarMarkup(current, "S", "top-avatar-image");
  button.title = current.displayName || current.username || "Profile";
  button.setAttribute("aria-label", `Profile: ${button.title}`);
}

async function getProfilePhotoUrl(fileId) {
  if (!fileId) return "";
  if (profilePhotoUrls.has(fileId)) return profilePhotoUrls.get(fileId);
  const response = await workerRequest(`/profile-photos/${encodeURIComponent(fileId)}`);
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "Unable to load profile picture.");
  }
  const blob = await response.blob();
  if (!blob.type.startsWith("image/")) throw new Error("Profile file is not a valid image.");
  const objectUrl = URL.createObjectURL(blob);
  profilePhotoUrls.set(fileId, objectUrl);
  return objectUrl;
}

function clearProfilePhotoCache(fileId) {
  if (!fileId || !profilePhotoUrls.has(fileId)) return;
  URL.revokeObjectURL(profilePhotoUrls.get(fileId));
  profilePhotoUrls.delete(fileId);
}

async function prepareProfilePhotos(profiles) {
  const unique = [...new Map((profiles || []).filter(Boolean).map(p => [p.uid || p.id || p.photoFileId, p])).values()];
  await Promise.all(unique.map(async profile => {
    if (!profile?.photoFileId) return;
    try { await getProfilePhotoUrl(profile.photoFileId); }
    catch (error) { console.warn("Profile photo could not be loaded:", error); }
  }));
}

async function loadPublicProfile(uid) {
  if (publicProfileCache.has(uid)) return publicProfileCache.get(uid);
  const snap = await getDoc(doc(db, "publicProfiles", uid));
  const profile = snap.exists() ? { uid, ...snap.data() } : { uid, username: "Student", displayName: "Student", photoFileId: "" };
  publicProfileCache.set(uid, profile);
  return profile;
}

async function saveProfilePhoto(file) {
  if (!current || !file) return;
  const allowed = ["image/jpeg", "image/png", "image/webp"];
  if (!allowed.includes(file.type)) return toast("Pilih gambar JPG, PNG atau WEBP sahaja.");
  if (file.size > 5 * 1024 * 1024) return toast("Saiz gambar maksimum ialah 5 MB.");
  const button = $("#saveProfilePhotoBtn");
  const status = $("#profilePhotoStatus");
  if (button) button.disabled = true;
  if (status) status.textContent = "Memuat naik gambar...";
  const previousId = current.photoFileId || "";
  let uploaded = null;
  try {
    uploaded = await uploadProfilePhotoFile(file);
    await setDoc(doc(db, "publicProfiles", current.uid), {
      uid: current.uid,
      username: current.username,
      displayName: current.displayName || current.username,
      photoFileId: uploaded.file_id,
      role: current.role,
      updatedAt: serverTimestamp()
    }, { merge: true });
    current.photoFileId = uploaded.file_id;
    const cached = publicProfileCache.get(current.uid) || {};
    publicProfileCache.set(current.uid, { ...cached, uid: current.uid, username: current.username, displayName: current.displayName, photoFileId: uploaded.file_id, role: current.role });
    clearProfilePhotoCache(previousId);
    await getProfilePhotoUrl(uploaded.file_id);
    renderTopAvatar();
    if (previousId && previousId !== uploaded.file_id) {
      try { await deleteProfilePhotoFile(previousId); } catch (cleanupError) { console.warn("Old profile photo cleanup failed:", cleanupError); }
    }
    openProfile();
    toast("Gambar profil berjaya dikemas kini.");
  } catch (error) {
    if (uploaded?.file_id) {
      try {
        await setDoc(doc(db, "publicProfiles", current.uid), {
          uid: current.uid,
          username: current.username,
          displayName: current.displayName || current.username,
          photoFileId: previousId,
          role: current.role,
          updatedAt: serverTimestamp()
        }, { merge: true });
      } catch (restoreError) { console.warn("Could not restore previous profile photo reference:", restoreError); }
      try { await deleteProfilePhotoFile(uploaded.file_id); } catch {}
    }
    if (status) status.textContent = error.message || "Muat naik gagal.";
    toast(error.message || "Tidak dapat menyimpan gambar profil.");
  } finally {
    if (button) button.disabled = false;
  }
}

async function removeProfilePhoto() {
  if (!current?.photoFileId) return;
  if (!confirm("Buang gambar profil dan gunakan avatar huruf semula?")) return;
  const oldId = current.photoFileId;
  const button = $("#removeProfilePhotoBtn");
  if (button) button.disabled = true;
  try {
    await setDoc(doc(db, "publicProfiles", current.uid), {
      uid: current.uid,
      username: current.username,
      displayName: current.displayName || current.username,
      photoFileId: "",
      role: current.role,
      updatedAt: serverTimestamp()
    }, { merge: true });
    current.photoFileId = "";
    const cached = publicProfileCache.get(current.uid) || {};
    publicProfileCache.set(current.uid, { ...cached, uid: current.uid, username: current.username, displayName: current.displayName, photoFileId: "", role: current.role });
    clearProfilePhotoCache(oldId);
    renderTopAvatar();
    try { await deleteProfilePhotoFile(oldId); } catch (cleanupError) { console.warn("Profile photo file cleanup failed:", cleanupError); }
    openProfile();
    toast("Gambar profil telah dibuang.");
  } catch (error) {
    toast(error.message || "Tidak dapat membuang gambar profil.");
  } finally {
    if (button) button.disabled = false;
  }
}

async function uploadProfilePhotoFile(file) {
  const form = new FormData();
  form.append("file", file);
  const response = await workerRequest("/profile-photos", { method: "POST", body: form });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Profile photo upload failed (${response.status}).`);
  return result;
}

async function deleteProfilePhotoFile(fileId) {
  if (!fileId) return;
  const response = await workerRequest(`/profile-photos/${encodeURIComponent(fileId)}`, { method: "DELETE" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Profile photo deletion failed (${response.status}).`);
}

async function deletePrivateFile(fileId) {
  if (!fileId) return;
  const response = await workerRequest(`/files/${encodeURIComponent(fileId)}`, { method: "DELETE" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `File deletion failed (${response.status}).`);
}

async function downloadPrivateFile(fileId, fileName) {
  const response = await workerRequest(`/files/${encodeURIComponent(fileId)}`);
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

let current = null;
let registrationInProgress = false;
let authMode = "login";
let page = "dashboard";
let contentFilter = { q: "", sort: "newest" };
let currentItems = [];
let currentAnnouncements = [];
let currentNotifications = [];
let stopNotificationsListener = null;
let clockTimer = null;
let prefs = JSON.parse(localStorage.getItem("ditStudyPrefs") || '{"theme":"dark","lang":"en"}');

const tr = {
  en: {
    dashboard:"Dashboard", homework:"Homework", notes:"Notes", resources:"Resources", leaderboard:"Leaderboard", directory:"Student Directory", activity:"Activity Feed",
    welcome:"Welcome to DIT STUDENT HUB", welcomeText:"Your learning space is ready. Choose where you want to start.",
    quick:"Quick access", emptyTitle:"Nothing here yet", emptyText:"This space is empty. New content will appear here when it is shared.",
    search:"Search title or subject...", newest:"Newest first", oldest:"Oldest first", az:"A–Z",
    add:"Create new", title:"Title", description:"Description", save:"Save", cancel:"Cancel",
    profile:"Profile", settings:"Account Settings", logout:"Logout", admin:"Admin Dashboard",
    announcements:"Announcements", noAnnouncements:"No announcements yet.", date:"Malaysia time",
    public:"Shared with all students", login:"Login", register:"Register"
  },
  bm: {
    dashboard:"Dashboard", homework:"Kerja Rumah", notes:"Nota", resources:"Sumber", leaderboard:"Kedudukan Pelajar", directory:"Direktori Pelajar",
    welcome:"Selamat datang ke DIT STUDENT HUB", welcomeText:"Ruang pembelajaran anda sudah sedia. Pilih bahagian untuk bermula.",
    quick:"Akses pantas", emptyTitle:"Belum ada kandungan", emptyText:"Ruang ini masih kosong. Kandungan akan muncul apabila dikongsi.",
    search:"Cari tajuk atau subjek...", newest:"Terbaharu", oldest:"Terlama", az:"A–Z",
    add:"Cipta baharu", title:"Tajuk", description:"Penerangan", save:"Simpan", cancel:"Batal",
    profile:"Profil", settings:"Tetapan Akaun", logout:"Log keluar", admin:"Admin Dashboard",
    announcements:"Pengumuman", noAnnouncements:"Belum ada pengumuman.", date:"Waktu Malaysia",
    public:"Dikongsi dengan semua pelajar", login:"Log masuk", register:"Daftar"
  }
};
const t = k => (tr[prefs.lang] || tr.en)[k] || k;
const safe = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const usernameKey = s => s.trim().toLowerCase();
const authEmail = s => `${usernameKey(s)}@${USER_DOMAIN}`;

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
}
function applyTheme() {
  document.body.classList.toggle("light", prefs.theme === "light");
  $("#langBtn").textContent = prefs.lang === "en" ? "BM" : "EN";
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
function closeModal() { $("#modalBackdrop").classList.add("hidden"); }
$("#modalClose").onclick = closeModal;
$("#modalBackdrop").onclick = e => { if (e.target.id === "modalBackdrop") closeModal(); };

function setAuthMode(mode) {
  authMode = mode;
  $("#loginTab").classList.toggle("active", mode === "login");
  $("#registerTab").classList.toggle("active", mode === "register");
  $("#authSubmit").textContent = t(mode);
  $("#rememberRow").classList.toggle("hidden", mode !== "login");
  $("#authHint").textContent = mode === "login"
    ? "New here? Register with a username and password."
    : "Already have an account? Choose Login.";
  $("#authPassword").autocomplete = mode === "login" ? "current-password" : "new-password";
}
$("#loginTab").onclick = () => setAuthMode("login");
$("#registerTab").onclick = () => setAuthMode("register");

function explainAuthError(error) {
  const code = error?.code || "";
  const messages = {
    "auth/invalid-credential":"Incorrect username or password.",
    "auth/email-already-in-use":"This username is already registered.",
    "auth/weak-password":"Password must contain at least 6 characters.",
    "auth/invalid-email":"Username format is not supported. Use letters, numbers and underscore.",
    "auth/network-request-failed":"Network error. Check your internet connection.",
    "auth/too-many-requests":"Too many attempts. Please wait and try again.",
    "permission-denied":"Firestore permission denied. Check your Security Rules."
  };
  toast(messages[code] || error?.message || "Something went wrong. Please try again.");
}

$("#authForm").onsubmit = async e => {
  e.preventDefault();
  const username = $("#authUsername").value.trim();
  const password = $("#authPassword").value;
  const key = usernameKey(username);
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    return toast("Username must be 3–24 characters using letters, numbers or underscore.");
  }
  if (password.length < 6) return toast("Password must contain at least 6 characters.");

  $("#authSubmit").disabled = true;
  try {
    const email = authEmail(username);
    if (authMode === "register") {
      const usernameRef = doc(db, "usernames", key);
      const existing = await getDoc(usernameRef);
      if (existing.exists()) return toast("Username already exists. Choose another one.");

      await setPersistence(auth, browserLocalPersistence);
      registrationInProgress = true;
      try {
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        // Create the profile and username mapping before allowing the auth observer
        // to load the dashboard. This avoids a race where loadProfile creates the
        // profile first and the registration flow then attempts a forbidden update.
        await setDoc(doc(db, "users", credential.user.uid), {
          displayName: username, username, createdAt: serverTimestamp()
        });
        await setDoc(usernameRef, { username, uid: credential.user.uid });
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
      const usernameRef = await getDoc(doc(db, "usernames", key));
      if (!usernameRef.exists()) return toast("Username not found. Please check your spelling.");
      const mappedUid = usernameRef.data().uid;
      await setPersistence(auth, $("#rememberMe").checked ? browserLocalPersistence : browserSessionPersistence);
      const credential = await signInWithEmailAndPassword(auth, email, password);
      if (credential.user.uid !== mappedUid) {
        await signOut(auth);
        throw new Error("Username mapping does not match this account. Contact the administrator.");
      }
      toast("Login successful.");
    }
  } catch (error) {
    explainAuthError(error);
  } finally {
    $("#authSubmit").disabled = false;
  }
};

$("#forgotBtn").onclick = () => toast("Username-based accounts use internal email aliases. Ask the administrator for account recovery; do not share your password.");

async function loadProfile(user) {
  const userSnap = await getDoc(doc(db, "users", user.uid));
  let data;
  if (userSnap.exists()) {
    data = userSnap.data();
  } else {
    const username = user.email?.split("@")[0] || "student";
    data = { displayName: username, username, createdAt: null };
    await setDoc(doc(db, "users", user.uid), {
      displayName: username, username, createdAt: serverTimestamp()
    });
  }
  const username = data.username || data.displayName || "Student";
  const [adminSnap, publicSnap] = await Promise.all([
    getDoc(doc(db, "admins", user.uid)),
    getDoc(doc(db, "publicProfiles", user.uid))
  ]);
  const publicData = publicSnap.exists() ? publicSnap.data() : {};
  const profile = {
    uid: user.uid, username, displayName: publicData.displayName || data.displayName || username,
    role: adminSnap.exists() ? "admin" : "student",
    isBlocked: data.isBlocked === true,
    blockReason: data.blockReason || "",
    createdAt: data.createdAt || null,
    photoFileId: publicData.photoFileId || ""
  };
  if (!publicSnap.exists() || publicData.role !== profile.role) {
    await setDoc(doc(db, "publicProfiles", user.uid), {
      uid: user.uid, username, displayName: profile.displayName,
      photoFileId: profile.photoFileId, role: profile.role,
      updatedAt: serverTimestamp()
    }, { merge: true });
  }
  publicProfileCache.set(user.uid, profile);
  return profile;
}

function updateNotificationBadge() {
  const dot = $("#notifDot");
  if (!dot) return;
  const unread = currentNotifications.filter(n => n.read !== true).length;
  dot.classList.toggle("hidden", unread === 0);
  dot.title = unread ? `${unread} unread notification(s)` : "No unread notifications";
}

function subscribeNotifications(uid) {
  if (stopNotificationsListener) stopNotificationsListener();
  const ownQuery = query(collection(db, "notifications"), where("userId", "==", uid));
  stopNotificationsListener = onSnapshot(ownQuery, snapshot => {
    currentNotifications = snapshot.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdMs || 0) - (a.createdMs || 0));
    updateNotificationBadge();
    if (!$("#modalBackdrop").classList.contains("hidden") && $("#modalTitle").textContent === t("announcements")) {
      renderNotificationsModal();
    }
  }, error => {
    console.error("Notification listener failed:", error);
    toast("Unable to load notifications. Check Firestore Rules.");
  });
}

async function markNotificationRead(id) {
  try {
    await updateDoc(doc(db, "notifications", id), { read: true, readAt: serverTimestamp() });
  } catch (error) { explainAuthError(error); }
}

async function markAllNotificationsRead() {
  const unread = currentNotifications.filter(n => n.read !== true);
  if (!unread.length) return;
  try {
    for (let i = 0; i < unread.length; i += 450) {
      const batch = writeBatch(db);
      unread.slice(i, i + 450).forEach(n => batch.update(doc(db, "notifications", n.id), {
        read: true, readAt: serverTimestamp()
      }));
      await batch.commit();
    }
    toast("All notifications marked as read.");
  } catch (error) { explainAuthError(error); }
}

function renderNotificationsModal() {
  const unread = currentNotifications.filter(n => n.read !== true).length;
  const body = currentNotifications.length
    ? currentNotifications.map(n => `<div class="notice ${n.read === true ? "" : "unread"}">
        <b>${safe(n.title || "Notification")}</b><p>${safe(n.body || "")}</p>
        <div class="notification-foot"><small>${n.createdMs ? new Date(n.createdMs).toLocaleString() : ""}</small>
        ${n.read === true ? `<span class="tiny muted">Read</span>` : `<button class="small-btn" data-read-notification="${safe(n.id)}">Mark as read</button>`}</div>
      </div>`).join("")
    : `<div class="empty"><strong>No notifications yet</strong>New updates from your learning hub will appear here.</div>`;
  showModal(t("announcements"), `<div class="notification-head"><span class="tiny muted">${unread} unread</span>
    ${unread ? `<button class="small-btn" id="markAllNotifications">Mark all as read</button>` : ""}</div>${body}`);
  $$('[data-read-notification]').forEach(button => {
    button.onclick = () => markNotificationRead(button.dataset.readNotification);
  });
  $("#markAllNotifications")?.addEventListener("click", markAllNotificationsRead);
}

onAuthStateChanged(auth, async user => {
  // Registration writes the Firestore profile and username mapping first;
  // do not route a newly-created account to Dashboard mid-registration.
  if (registrationInProgress) return;
  if (!user) {
    if (stopNotificationsListener) stopNotificationsListener();
    stopNotificationsListener = null;
    currentNotifications = [];
    updateNotificationBadge();
    current = null;
    $("#appView").classList.add("hidden");
    $("#authView").classList.remove("hidden");
    return;
  }
  try {
    current = await loadProfile(user);
    if (current.isBlocked && current.role !== "admin") {
      toast("This account is currently suspended. Contact the administrator.");
      await signOut(auth);
      return;
    }
    subscribeNotifications(user.uid);
    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    renderTopAvatar();
    if (current.photoFileId) {
      getProfilePhotoUrl(current.photoFileId).then(renderTopAvatar).catch(error => console.warn("Header photo unavailable:", error));
    }
    $("#adminAction").classList.toggle("hidden", current.role !== "admin");
    render();
  } catch (error) {
    console.error(error);
    toast("Unable to load your profile. Check Firestore Rules.");
  }
});

async function logout() {
  for (const url of profilePhotoUrls.values()) URL.revokeObjectURL(url);
  profilePhotoUrls.clear();
  publicProfileCache.clear();
  await signOut(auth);
  $("#profileMenu").classList.add("hidden");
  $("#authForm").reset();
  setAuthMode("login");
}
$("#logoutBtn").onclick = logout;
$("#avatarBtn").onclick = () => $("#profileMenu").classList.toggle("hidden");
document.addEventListener("click", e => {
  if (!e.target.closest(".profile-wrap")) $("#profileMenu").classList.add("hidden");
});
$("#menuBtn").onclick = () => $("#sidebar").classList.toggle("open");
$("#themeBtn").onclick = () => { prefs.theme = prefs.theme === "dark" ? "light" : "dark"; savePrefs(); };
$("#langBtn").onclick = () => { prefs.lang = prefs.lang === "en" ? "bm" : "en"; savePrefs(); render(); };
$("#profileAction").onclick = openProfile;
$("#settingsAction").onclick = openSettings;
$("#adminAction").onclick = openAdmin;
$("#notificationBtn").onclick = openAnnouncements;

function go(nextPage) {
  page = nextPage;
  contentFilter = { q: "", sort: "newest" };
  $("#sidebar").classList.remove("open");
  render();
}
$$(".nav-item").forEach(button => button.onclick = () => go(button.dataset.page));

function render() {
  if (!current) return;
  applyTheme();
  $$(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  $("#topTitle").textContent = t(page);
  if (page === "dashboard") renderDashboard();
else if (["homework", "notes", "resources"].includes(page)) renderItems();
  else if (page === "leaderboard") renderLeaderboard();
  else if (page === "directory") renderStudentDirectory();
  else if (page === "activity") renderActivityFeed();
  else renderDashboard();
}

function renderDashboard() {
  $("#pageContent").innerHTML = `
    <div class="welcome">
      <div class="eyebrow">DIT STUDENT HUB</div>
      <h1>${t("welcome")}, ${safe(current.username)}.</h1>
      <p>${t("welcomeText")}</p>
      <div class="clockline"><span>◷</span><span id="clock"></span><span>· ${t("date")}</span></div>
    </div>
    <h2 style="font-size:17px;margin:28px 0 14px">${t("quick")}</h2>
    <div class="quick-grid">
      <div class="quick-card" data-go="homework"><div class="quick-icon">▤</div><h3>${t("homework")}</h3><p>Open shared homework and assignments.</p></div>
      <div class="quick-card" data-go="notes"><div class="quick-icon">▧</div><h3>${t("notes")}</h3><p>Browse study notes.</p></div>
      <div class="quick-card" data-go="resources"><div class="quick-icon">↗</div><h3>${t("resources")}</h3><p>Explore useful learning materials.</p></div>
    </div>
    <div style="margin-top:18px"><button class="secondary" id="announcementLink">${t("announcements")} →</button></div>`;
  $$("[data-go]").forEach(el => el.onclick = () => go(el.dataset.go));
  $("#announcementLink").onclick = openAnnouncements;
  updateClock();
  clearInterval(clockTimer);
  clockTimer = setInterval(updateClock, 1000);
}
function updateClock() {
  const el = $("#clock");
  if (el) el.textContent = new Intl.DateTimeFormat("en-MY", {
    timeZone:"Asia/Kuala_Lumpur", dateStyle:"full", timeStyle:"medium", hour12:true
  }).format(new Date());
}

async function renderLeaderboard() {
  const host = $("#pageContent");
  host.innerHTML = `<div class="empty"><strong>Loading leaderboard...</strong>Calculating Likes received.</div>`;
  try {
    const totals = new Map();
    const names = new Map();
    const types = ["homework", "notes", "resources"];
    // Count real Like documents on public content; no client-editable score field is trusted.
    for (const type of types) {
      const snap = await getDocs(collection(db, type));
      const content = snap.docs.filter(d => {
        const data = d.data();
        return data.visibility === "public" && typeof data.ownerUid === "string" && data.ownerUid;
      });
      const counts = await Promise.all(content.map(async d => {
        const likes = await getDocs(collection(db, type, d.id, "likes"));
        return { uid: d.data().ownerUid, name: d.data().owner || "Student", count: likes.size };
      }));
      counts.forEach(({uid, name, count}) => {
        totals.set(uid, (totals.get(uid) || 0) + count);
        if (!names.has(uid) && name) names.set(uid, name);
      });
    }

    const ids = [...totals.keys()];
    const profiles = await Promise.all(ids.map(uid => getDoc(doc(db, "publicProfiles", uid))));
    let rows = ids.map((uid, i) => {
      const profile = profiles[i].exists() ? profiles[i].data() : {};
      return {
        uid,
        name: profile.displayName || profile.username || names.get(uid) || "Student",
        username: profile.username || "student",
        photoFileId: profile.photoFileId || "",
        role: profile.role || (uid === current.uid ? current.role : "student"),
        score: totals.get(uid) || 0
      };
    }).sort((a,b) => b.score - a.score || a.name.localeCompare(b.name));

    await prepareProfilePhotos(rows);
    const ranked = rows.map((row, i) => ({...row, rank:i + 1}));
    const top = ranked.slice(0, 50);
    const mine = ranked.find(row => row.uid === current.uid);
    if (mine && !top.some(row => row.uid === current.uid)) top.push(mine);

    host.innerHTML = `
      <div class="section-head"><div><h1>${t("leaderboard")}</h1><p class="muted">Ranking berdasarkan jumlah Like diterima pada Homework, Notes dan Resources.</p></div></div>
      <div class="leaderboard-card">
        <div class="leaderboard-head"><span>KEDUDUKAN</span><span>PELAJAR</span><span>LIKES</span></div>
        ${top.length ? top.map(row => `
          <div class="leaderboard-row ${row.uid === current.uid ? "is-me" : ""}">
            <div class="leader-rank">${row.rank <= 3 ? ["🥇","🥈","🥉"][row.rank - 1] : `#${row.rank}`}</div>
            <div class="leader-person">${avatarMarkup(row, "S", "leader-avatar")}<span>${safe(row.name)}${row.uid === current.uid ? ` <small>(You)</small>` : ""}</span></div>
            <strong class="leader-score">♥ ${row.score}</strong>
          </div>`).join("") : `<div class="empty"><strong>Belum ada markah</strong>Like yang diterima akan dipaparkan di sini.</div>`}
      </div>
      <p class="tiny muted" style="margin-top:12px">Markah dikira daripada Like unik yang masih aktif. Like sendiri tidak dikira sebagai kandungan tambahan.</p>`;
  } catch (error) {
    console.error("Leaderboard failed:", error);
    host.innerHTML = `<div class="empty"><strong>Unable to load leaderboard</strong>${safe(error.message || "Please check Firestore Rules.")}</div>`;
  }
}

async function renderStudentDirectory() {
  const host = $("#pageContent");
  host.innerHTML = `<div class="empty"><strong>Loading student directory...</strong>Please wait.</div>`;
  try {
    // Only public profile documents are queried; private user records are never listed here.
    const snap = await getDocs(collection(db, "publicProfiles"));
    const students = snap.docs.map(d => ({ uid:d.id, ...d.data() }))
      .filter(p => p.uid && (p.displayName || p.username))
      .sort((a,b) => String(a.displayName || a.username).localeCompare(String(b.displayName || b.username)));

    host.innerHTML = `
      <div class="section-head"><div><h1>${t("directory")}</h1><p class="muted">${prefs.lang === "bm" ? "Cari dan lihat profil awam rakan pelajar." : "Search and view classmates’ public profiles."}</p></div></div>
      <div class="toolbar directory-toolbar"><input id="studentSearch" type="search" placeholder="${prefs.lang === "bm" ? "Cari nama atau username..." : "Search name or username..."}" aria-label="Cari pelajar"></div>
      <div id="studentGrid" class="student-grid"></div>`;

    await prepareProfilePhotos(students);
    const grid = $("#studentGrid");
    const draw = () => {
      const q = $("#studentSearch").value.trim().toLocaleLowerCase();
      const filtered = students.filter(p => `${p.displayName || ""} ${p.username || ""}`.toLocaleLowerCase().includes(q));
      grid.innerHTML = filtered.length ? filtered.map(p => {
        const name = p.displayName || p.username || "Student";
        const profile = { ...p, role: p.role || (p.uid === current.uid ? current.role : "student") };
        return `<button type="button" class="student-card" data-student-uid="${safe(p.uid)}">
          ${avatarMarkup(profile, "S", "student-avatar")}
          <span class="student-card-info"><b>${safe(name)}</b><small>@${safe(p.username || "student")}</small></span>
          <span class="student-card-arrow">›</span>
        </button>`;
      }).join("") : `<div class="empty"><strong>${prefs.lang === "bm" ? "Tiada pelajar ditemui" : "No students found"}</strong>${prefs.lang === "bm" ? "Cuba nama atau username yang lain." : "Try another name or username."}</div>`;
      grid.querySelectorAll("[data-student-uid]").forEach(button => {
        button.onclick = () => openStudentPublicProfile(button.dataset.studentUid, students);
      });
    };
    $("#studentSearch").addEventListener("input", draw);
    draw();
  } catch (error) {
    console.error("Student directory failed:", error);
    host.innerHTML = `<div class="empty"><strong>${prefs.lang === "bm" ? "Direktori tidak dapat dimuatkan" : "Unable to load directory"}</strong>${safe(error.message || "Check Firestore Rules for publicProfiles.")}</div>`;
  }
}

async function openStudentPublicProfile(uid, students) {
  const profile = students.find(p => p.uid === uid);
  if (!profile) return;
  const name = profile.displayName || profile.username || "Student";
  profile.role = profile.role || (uid === current.uid ? current.role : "student");
  if (profile.photoFileId) { try { await getProfilePhotoUrl(profile.photoFileId); } catch (error) { console.warn(error); } }
  showModal("Student Profile", `
    <div class="profile-hero">
      ${avatarMarkup(profile, "S", "profile-avatar-large")}
      <div><h3>${safe(name)}</h3><p class="muted">${uid === current.uid ? "Your public profile" : "DIT STUDY student"}</p></div>
    </div>
    <div class="public-profile-details">
      <div><small>DISPLAY NAME</small><b>${safe(name)}</b></div>
      <div><small>USERNAME</small><b>@${safe(profile.username || "student")}</b></div>
    </div>
    ${uid === current.uid ? `<button class="primary full" id="editOwnProfile">Edit My Profile</button>` : ""}
  `);
  if (uid === current.uid) $("#editOwnProfile").onclick = openProfile;
}

async function renderActivityFeed() {
  const host = $("#pageContent");
  const bm = prefs.lang === "bm";
  host.innerHTML = `<div class="empty"><strong>${bm ? "Memuatkan aktiviti..." : "Loading activity..."}</strong>${bm ? "Sila tunggu." : "Please wait."}</div>`;
  try {
    const types = ["homework", "notes", "resources"];
    const [profileSnap, ...contentSnaps] = await Promise.all([
      getDocs(collection(db, "publicProfiles")),
      ...types.map(type => getDocs(collection(db, type)))
    ]);
    const profiles = new Map(profileSnap.docs.map(d => [d.id, { uid:d.id, ...d.data() }]));
    await prepareProfilePhotos([...profiles.values()]);
    let activities = [];
    contentSnaps.forEach((snap, index) => snap.forEach(d => {
      const item = d.data();
      if (item.visibility === "private") return;
      const uid = item.ownerUid || item.owner || "";
      const profile = profiles.get(uid) || {};
      const createdAtMs = item.createdAt?.toMillis?.()
        || (item.createdAt instanceof Date ? item.createdAt.getTime() : 0)
        || Number(item.createdMs || 0);
      activities.push({ id:d.id, type:types[index], uid, title:item.title || (bm ? "Tanpa tajuk" : "Untitled"), description:item.description || "", courseCode:item.courseCode || "", name:profile.displayName || profile.username || item.ownerName || (bm ? "Pelajar" : "Student"), username:profile.username || "", photoFileId:profile.photoFileId || "", role:profile.role || "student", time:createdAtMs });
    }));
    activities.sort((a,b) => b.time-a.time);
    activities = activities.slice(0,60);
    host.innerHTML = `<div class="section-head"><div><h1>${bm ? "Aktiviti Terkini" : "Activity Feed"}</h1><p class="muted">${bm ? "Perkongsian terbaru daripada komuniti DIT STUDY." : "Recent public contributions from the DIT STUDY community."}</p></div></div><div class="activity-feed" id="activityFeed"></div>`;
    const feed = $("#activityFeed");
    feed.innerHTML = activities.length ? activities.map(a => {
      const icon = a.type === "homework" ? "▤" : a.type === "notes" ? "▧" : "↗";
      const date = a.time ? new Intl.DateTimeFormat(bm ? "ms-MY" : "en-MY", { dateStyle:"medium", timeStyle:"short" }).format(new Date(a.time)) : (bm ? "Tarikh tidak tersedia" : "Date unavailable");
      return `<article class="activity-card"><div class="activity-icon">${icon}</div><div class="activity-main"><div class="activity-meta">${avatarMarkup(a, "S", "activity-avatar")}<b>${safe(a.name)}</b><span>${bm ? "berkongsi" : "shared"} ${safe(a.type)}</span></div><h3>${safe(a.title)}</h3>${a.courseCode ? `<small>${safe(a.courseCode)}</small>` : ""}<p>${safe(a.description).slice(0,180)}</p><div class="activity-date">${safe(date)}</div></div><button class="secondary activity-open" data-activity-type="${a.type}">${bm ? "Lihat" : "View"} →</button></article>`;
    }).join("") : `<div class="empty"><strong>${bm ? "Belum ada aktiviti" : "No activity yet"}</strong>${bm ? "Perkongsian awam akan dipaparkan di sini." : "Public contributions will appear here."}</div>`;
    feed.querySelectorAll("[data-activity-type]").forEach(btn => btn.onclick = () => go(btn.dataset.activityType));
  } catch (error) {
    console.error("Activity feed failed:", error);
    host.innerHTML = `<div class="empty"><strong>${bm ? "Aktiviti tidak dapat dimuatkan" : "Unable to load activity"}</strong>${safe(error.message || "Check Firestore Rules.")}</div>`;
  }
}

async function fetchItems(type) {
  const snap = await getDocs(collection(db, type));
  const rows = [];
  snap.forEach(d => rows.push({ id:d.id, ...d.data() }));
  return rows.filter(item => item.visibility !== "private" || item.ownerUid === current.uid || current.role === "admin");
}
async function renderItems() {
  const type = page;
  $("#pageContent").innerHTML = `<div class="empty"><strong>Loading...</strong>Please wait.</div>`;
  try {
    let items = await fetchItems(type);
    const ownerProfiles = await Promise.all([...new Set(items.map(item => item.ownerUid).filter(Boolean))].map(loadPublicProfile));
    await prepareProfilePhotos(ownerProfiles);
    // Like state is stored per user in a nested collection. A fixed document ID
    // (the user's UID) prevents duplicate likes from the same account.
    items = await Promise.all(items.map(async item => {
      const likesRef = collection(db, type, item.id, "likes");
      const [likesSnap, myLikeSnap] = await Promise.all([
        getDocs(likesRef),
        getDoc(doc(db, type, item.id, "likes", current.uid))
      ]);
      return { ...item, likeCount: likesSnap.size, likedByMe: myLikeSnap.exists() };
    }));
    currentItems = items;
    const q = contentFilter.q.toLowerCase();
    items = items.filter(i => `${i.title || ""} ${i.category || ""} ${i.courseCode || ""} ${i.description || ""}`.toLowerCase().includes(q));
    items.sort((a,b) => contentFilter.sort === "az"
      ? String(a.title).localeCompare(String(b.title))
      : contentFilter.sort === "oldest"
        ? (a.createdMs || 0) - (b.createdMs || 0)
        : (b.createdMs || 0) - (a.createdMs || 0));
    $("#pageContent").innerHTML = `
      <div class="section-head">
        <h1>${t(type)}</h1>
        <div class="toolbar">
          <input id="searchBox" placeholder="${t("search")}" value="${safe(contentFilter.q)}">
          <select id="sortSelect">
            <option value="newest">${t("newest")}</option>
            <option value="oldest" ${contentFilter.sort === "oldest" ? "selected" : ""}>${t("oldest")}</option>
            <option value="az" ${contentFilter.sort === "az" ? "selected" : ""}>${t("az")}</option>
          </select>
          <button class="primary" id="addItem">＋ ${t("add")}</button>
        </div>
      </div>
      ${items.length ? `<div class="item-list">${items.map(itemCard).join("")}</div>` :
        `<div class="empty"><strong>${t("emptyTitle")}</strong>${t("emptyText")}</div>`}`;
    $("#searchBox").oninput = e => { contentFilter.q = e.target.value; renderItems(); };
    $("#sortSelect").onchange = e => { contentFilter.sort = e.target.value; renderItems(); };
    if ($("#addItem")) $("#addItem").onclick = () => openItemEditor();
    $$("[data-open]").forEach(b => b.onclick = () => viewItem(b.dataset.open));
    $$(`[data-like]`).forEach(b => b.onclick = () => toggleLike(b.dataset.like));
    $$("[data-download]").forEach(b => b.onclick = async () => {
      const item = currentItems.find(x => x.id === b.dataset.download);
      if (!item) return;
      try {
        b.disabled = true;
        if (item.fileId) await downloadPrivateFile(item.fileId, item.fileName);
        else if (item.fileUrl && /^https?:\/\//i.test(item.fileUrl)) window.open(item.fileUrl, "_blank", "noopener");
        else toast("No attachment is available.");
      } catch (error) {
        toast(error.message || "Unable to download attachment.");
      } finally {
        b.disabled = false;
      }
    });
    $$("[data-edit]").forEach(b => b.onclick = () => openItemEditor(b.dataset.edit));
    $$("[data-delete]").forEach(b => b.onclick = () => deleteItem(b.dataset.delete));
  } catch (error) {
    console.error(error);
    $("#pageContent").innerHTML = `<div class="empty"><strong>Unable to load content</strong>${safe(error.message)}</div>`;
  }
}
function itemCard(item) {
  const mine = item.ownerUid === current.uid || current.role === "admin";
  const ownerProfile = publicProfileCache.get(item.ownerUid) || { displayName:item.owner || "Admin", username:"student", role:item.ownerUid === current.uid ? current.role : "student" };
  return `<article class="item-card">
    <h3>${safe(item.title)}</h3>
    <div class="item-meta item-owner-meta">${avatarMarkup(ownerProfile, "S", "item-owner-avatar")}<span>${safe(ownerProfile.displayName || item.owner || "Admin")} · ${item.createdMs ? new Date(item.createdMs).toLocaleDateString() : ""}</span></div>
    <div class="user-content">
  ${(item.description || "").split(/\r?\n/).map(line =>
    line.trim()
      ? `<p class="user-para">${safe(line)}</p>`
      : `<div class="user-para user-para-empty"></div>`
  ).join("")}
</div>
    ${item.fileName ? `<div class="item-meta">Attachment: ${safe(item.fileName)}</div>` : ""}
    <div class="item-actions">
      <button class="small-btn" data-open="${safe(item.id)}">Open</button>
      <button class="small-btn like-btn" data-like="${safe(item.id)}" aria-pressed="${item.likedByMe ? "true" : "false"}">${item.likedByMe ? "♥ Liked" : "♡ Like"} · ${Number(item.likeCount || 0)}</button>
      ${item.fileId || item.fileUrl ? `<button class="small-btn" data-download="${safe(item.id)}">Download attachment</button>` : ""}
      ${mine ? `<button class="small-btn" data-edit="${safe(item.id)}">Edit</button><button class="small-btn" data-delete="${safe(item.id)}">Delete</button>` : ""}
    </div>
  </article>`;
}
async function toggleLike(itemId) {
  const item = currentItems.find(x => x.id === itemId);
  if (!item || !current) return;
  const likeRef = doc(db, page, itemId, "likes", current.uid);
  const button = [...$$("[data-like]")].find(el => el.dataset.like === itemId);
  try {
    if (button) button.disabled = true;
    // A transaction prevents rapid repeated taps from creating inconsistent Like state.
    await runTransaction(db, async transaction => {
      const existing = await transaction.get(likeRef);
      if (existing.exists()) {
        transaction.delete(likeRef);
      } else {
        transaction.set(likeRef, { userId: current.uid, createdAt: serverTimestamp() });
      }
    });
    await renderItems();
  } catch (error) {
    console.error("Like update failed:", error);
    toast(error.message || "Unable to update Like.");
    if (button) button.disabled = false;
  }
}

function openItemEditor(id = null) {
  if (!current) return toast("Please log in first.");
  const item = currentItems.find(x => x.id === id);
  if (id && (!item || (item.ownerUid !== current.uid && current.role !== "admin"))) return toast("You can only edit your own content.");
  showModal(item ? "Edit content" : `Create ${page}`, `
    <form id="itemForm">
      <label>${t("title")}</label><input class="field" name="title" required maxlength="100" value="${safe(item?.title || "")}">
      <label>Subject</label><input class="field" name="category" required maxlength="60" value="${safe(item?.category || "")}" placeholder="e.g. Operating Systems">
      <label>Course Code</label><input class="field" name="courseCode" required maxlength="30" value="${safe(item?.courseCode || "")}" placeholder="e.g. DFC10273">
      <label>${t("description")}</label><textarea class="field" name="description" placeholder="Optional — add extra details if needed">${safe(item?.description || "")}</textarea>
      <label>Attachment (image, PDF, Word or PowerPoint, maximum 25 MB)</label>
      <input class="field" type="file" name="attachment" accept="image/jpeg,image/png,image/webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation">
      <p class="tiny muted" id="uploadStatus">${item?.fileName ? `Current attachment: ${safe(item.fileName)}. Choose a new file only to replace it.` : "Optional. Supported: JPG, PNG, WEBP, GIF, PDF, DOC, DOCX, PPT and PPTX."}</p>
      <button class="primary full" id="saveItemButton" type="submit">${t("save")}</button>
    </form>`);
  $("#itemForm").onsubmit = async e => {
    e.preventDefault();
    const submitButton = $("#saveItemButton");
    const status = $("#uploadStatus");
    const form = new FormData(e.target);
    const selectedFile = $("#itemForm").elements.attachment.files[0] || null;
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
        if (selectedFile.size > 25 * 1024 * 1024) throw new Error("The selected file exceeds the 25 MB limit.");
        status.textContent = "Uploading privately to Google Drive...";
        uploaded = await uploadPrivateFile(selectedFile);
        payload.fileId = uploaded.file_id;
        payload.fileName = uploaded.name;
        payload.fileMimeType = uploaded.mime_type;
        payload.fileOwnerUid = current.uid;
        payload.fileUrl = "";
      }

      const contentRef = item
        ? doc(db, page, item.id)
        : doc(collection(db, page));

      if (item) {
        await updateDoc(contentRef, payload);
      } else {
        await setDoc(contentRef, { ...payload, createdAt: serverTimestamp() });
      }

      // Link the Drive file to its Firestore content record so the Worker
      // can enforce public/private visibility and ownership on every download.
      if (payload.fileId) {
        status.textContent = "Securing attachment access...";
        await linkPrivateFile(payload.fileId, page, contentRef.id);
      }

      // Delete the previous attachment only after the replacement, Firestore save,
      // and Worker link succeed.
      if (uploaded && oldFileId && oldFileOwnerUid === current.uid) {
        try {
          await deletePrivateFile(oldFileId);
        } catch (deleteError) {
          console.warn("Old attachment could not be deleted:", deleteError);
          toast("Content saved. The previous attachment may need admin cleanup.");
        }
      }

      closeModal();
      toast("Saved to Firebase.");
      renderItems();
    } catch (error) {
      console.error(error);
      status.textContent = error.message || "Unable to save content.";
      toast(error.message || "Unable to save content.");
    } finally {
      submitButton.disabled = false;
    }
  };
}
async function viewItem(id) {
  const item = currentItems.find(x => x.id === id);
  if (!item) return;
  const type = page;
  const attachment = item.fileId
    ? `<p><button class="secondary" id="downloadModalAttachment" type="button">${safe(item.fileName || "Download attachment")}</button></p>`
    : item.fileUrl && /^https?:\/\//i.test(item.fileUrl)
      ? `<p><a href="${safe(item.fileUrl)}" target="_blank" rel="noopener noreferrer">${safe(item.fileName || "Open / Download file")}</a></p>`
      : "";
  showModal(item.title, `<p class="item-meta">${safe(item.category)} · ${safe(item.owner)}</p><p>${safe(item.description || "No description.")}</p>${attachment}`);
  const downloadButton = $("#downloadModalAttachment");
  if (downloadButton) downloadButton.onclick = async () => {
    try { downloadButton.disabled = true; await downloadPrivateFile(item.fileId, item.fileName); }
    catch (error) { toast(error.message || "Unable to download attachment."); }
    finally { downloadButton.disabled = false; }
  };
}

function confirmDeleteDialog() {
  return new Promise(resolve => {
    const finish = value => {
      closeModal();
      $("#modalClose").onclick = closeModal;
      $("#modalBackdrop").onclick = e => { if (e.target.id === "modalBackdrop") closeModal(); };
      resolve(value);
    };
    showModal("Confirm deletion", `
      <div class="confirm-dialog">
        <div class="confirm-icon" aria-hidden="true">!</div>
        <h3>Delete this content?</h3>
        <p>This action cannot be undone. The content and its attachment will be permanently deleted.</p>
        <div class="confirm-actions">
          <button class="secondary" id="cancelDelete" type="button">Cancel</button>
          <button class="confirm-danger" id="confirmDelete" type="button">Delete permanently</button>
        </div>
      </div>
    `);
    $("#cancelDelete").onclick = () => finish(false);
    $("#confirmDelete").onclick = () => finish(true);
    $("#modalClose").onclick = () => finish(false);
    $("#modalBackdrop").onclick = e => { if (e.target.id === "modalBackdrop") finish(false); };
  });
}

async function deleteItem(id) {
  const item = currentItems.find(x => x.id === id);

  if (!item || (item.ownerUid !== current.uid && current.role !== "admin")) {
    return toast("You can only delete your own content.");
  }

  const confirmed = await confirmDeleteDialog();
  if (!confirmed) return;

  try {
    // Delete the Google Drive attachment first.
    if (item.fileId) {
      await deletePrivateFile(item.fileId);
    }

    // Delete the Firestore content only after file deletion succeeds.
    await deleteDoc(doc(db, page, id));

    toast("Content and attachment deleted.");
    renderItems();

  } catch (error) {
    console.error("Delete failed:", error);
    toast(error.message || "Unable to delete content.");
  }
}
async function openAnnouncements() {
  renderNotificationsModal();
}

function openProfile() {
  const profile = { ...current, role: current.role };
  const photo = avatarMarkup(profile, "S", "profile-avatar-large");
  showModal(t("profile"), `
    <div class="profile-hero profile-hero-photo">
      ${photo}
      <div><h3>${safe(current.displayName || current.username)}</h3><p class="muted">${current.role === "admin" ? "Administrator" : "Student"}</p></div>
    </div>
    <div class="profile-photo-controls">
      <label for="profilePhotoInput">Gambar profil</label>
      <input class="field" id="profilePhotoInput" type="file" accept="image/jpeg,image/png,image/webp">
      <p class="tiny muted" id="profilePhotoStatus">JPG, PNG atau WEBP · Maksimum 5 MB.</p>
      <div class="profile-photo-actions">
        <button class="primary" type="button" id="saveProfilePhotoBtn">Muat naik / Tukar gambar</button>
        ${current.photoFileId ? `<button class="secondary" type="button" id="removeProfilePhotoBtn">Buang gambar</button>` : ""}
      </div>
    </div>
    <form id="displayNameForm">
      <label for="profileDisplayName">Display Name</label>
      <input class="field" id="profileDisplayName" name="displayName" minlength="2" maxlength="30" value="${safe(current.displayName || current.username)}" required autocomplete="nickname">
      <p class="tiny muted">2–30 characters. Letters, numbers and spaces only. Your Display Name must be unique. Your username cannot be changed.</p>
      <label>Username</label>
      <input class="field" value="${safe(current.username)}" readonly>
      <button class="primary full" type="submit">Save Profile</button>
    </form>
  `);
  $("#displayNameForm").onsubmit = saveDisplayName;
  $("#saveProfilePhotoBtn").onclick = () => {
    const file = $("#profilePhotoInput").files?.[0];
    if (!file) return toast("Pilih gambar terlebih dahulu.");
    saveProfilePhoto(file);
  };
  if ($("#removeProfilePhotoBtn")) $("#removeProfilePhotoBtn").onclick = removeProfilePhoto;
}

async function saveDisplayName(event) {
  event.preventDefault();
  const input = $("#profileDisplayName");
  const displayName = input.value.trim().replace(/\s+/g, " ");
  if (displayName.length < 2 || displayName.length > 30 || !/^[A-Za-z0-9 ]+$/.test(displayName)) {
    return toast("Display Name must be 2–30 characters using letters, numbers and spaces only.");
  }
  if (displayName === current.displayName) return toast("No changes to save.");

  const saveButton = $("#displayNameForm button[type=submit]");
  saveButton.disabled = true;
  try {
    await runTransaction(db, async transaction => {
      const newNameRef = doc(db, "displayNames", displayName);
      const oldNameRef = doc(db, "displayNames", current.displayName);
      const newNameSnap = await transaction.get(newNameRef);
      if (newNameSnap.exists() && newNameSnap.data().uid !== current.uid) {
        throw new Error("This Display Name is already in use. Please choose another one.");
      }
      const oldNameSnap = current.displayName ? await transaction.get(oldNameRef) : null;
      if (!newNameSnap.exists()) {
        transaction.set(newNameRef, { uid: current.uid, displayName, createdAt: serverTimestamp() });
      }
      if (oldNameSnap?.exists() && oldNameSnap.data().uid === current.uid && oldNameRef.path !== newNameRef.path) {
        transaction.delete(oldNameRef);
      }
      transaction.update(doc(db, "users", current.uid), { displayName });
      transaction.set(doc(db, "publicProfiles", current.uid), {
        uid: current.uid,
        username: current.username,
        displayName,
        photoFileId: current.photoFileId || "",
        role: current.role,
        updatedAt: serverTimestamp()
      }, { merge: true });
    });
    current.displayName = displayName;
    const cachedProfile = publicProfileCache.get(current.uid) || {};
    publicProfileCache.set(current.uid, { ...cachedProfile, uid:current.uid, username:current.username, displayName, photoFileId:current.photoFileId || "", role:current.role });
    renderTopAvatar();
    closeModal();
    toast("Profile updated!");
  } catch (error) {
    console.error("Profile update failed:", error);
    toast(error.message || "Unable to update profile.");
  } finally {
    saveButton.disabled = false;
  }
}
function openSettings() {
  showModal(t("settings"), `<form id="passwordForm">
    <label>New password (minimum 6 characters)</label>
    <input class="field" type="password" name="password" minlength="6" required>
    <button class="primary full">Update password</button>
    <p class="tiny muted">If Firebase says the session is too old, log out and sign in again before changing the password.</p>
  </form>`);
  $("#passwordForm").onsubmit = async e => {
    e.preventDefault();
    const password = new FormData(e.target).get("password");
    try {
      await updatePassword(auth.currentUser, password);
      closeModal();
      toast("Password updated in Firebase.");
    } catch (error) { explainAuthError(error); }
  };
}
async function openAdmin() {
  if (current?.role !== "admin") return toast("Admin access only.");
  try {
    const [usersSnap, homeworkSnap, notesSnap, resourcesSnap] = await Promise.all([
      getDocs(collection(db, "users")),
      getDocs(collection(db, "homework")),
      getDocs(collection(db, "notes")),
      getDocs(collection(db, "resources"))
    ]);
    const accounts = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() }))
      .sort((a, b) => String(a.displayName || a.username || "").localeCompare(String(b.displayName || b.username || "")));
    const blockedCount = accounts.filter(a => a.isBlocked === true).length;
    const counts = { homework: homeworkSnap.size, notes: notesSnap.size, resources: resourcesSnap.size };
    const accountRows = list => list.length ? list.map(a => `
      <div class="admin-account-row">
        <div class="admin-account-info">
          <b>${safe(a.displayName || a.username || "Student")}</b>
          <span>@${safe(a.username || "unknown")} · ${a.isBlocked === true ? '<i class="admin-status blocked">Suspended</i>' : '<i class="admin-status active">Active</i>'}</span>
          <small>${safe(a.uid.slice(0, 12))}…</small>
        </div>
        ${a.uid === current.uid ? '<span class="tiny muted">You</span>' : a.isBlocked === true
          ? `<button class="small-btn" data-account-action="unblock" data-uid="${safe(a.uid)}">Unblock</button>`
          : `<button class="small-btn admin-block-btn" data-account-action="block" data-uid="${safe(a.uid)}">Suspend</button>`}
      </div>`).join("") : '<div class="empty"><strong>No student accounts yet</strong>Registered accounts will appear here.</div>';

    showModal(t("admin"), `
      <div class="admin-overview-grid">
        <div class="stat"><b>${accounts.length}</b><span>Student accounts</span></div>
        <div class="stat"><b>${accounts.length - blockedCount}</b><span>Active</span></div>
        <div class="stat"><b>${blockedCount}</b><span>Suspended</span></div>
      </div>
      <h3 class="admin-section-title">Content overview</h3>
      <div class="profile-stats">
        <div class="stat"><b>${counts.homework}</b>Homework</div>
        <div class="stat"><b>${counts.notes}</b>Notes</div>
        <div class="stat"><b>${counts.resources}</b>Resources</div>
      </div>
      <p class="tiny muted">Admins can manage all shared content from its section. Student content ownership and access are enforced by Firestore Rules.</p>
      <h3 class="admin-section-title">Manage student accounts</h3>
      <input class="field" id="adminAccountSearch" placeholder="Search name or username..." autocomplete="off">
      <div id="adminAccountList" class="admin-account-list">${accountRows(accounts)}</div>
      <h3 class="admin-section-title">Publish announcement</h3>
      <form id="announcementForm">
        <label>Title</label><input class="field" name="title" required maxlength="100">
        <label>Message</label><textarea class="field" name="body" required maxlength="2000"></textarea>
        <button class="primary full" type="submit">Publish announcement</button>
      </form>
      <p class="tiny muted">Suspending an account blocks access to protected Firestore content. It does not delete the account or its files.</p>`);

    const searchBox = $("#adminAccountSearch");
    const listBox = $("#adminAccountList");
    const drawAccounts = () => {
      const term = searchBox.value.trim().toLowerCase();
      const filtered = accounts.filter(a => `${a.displayName || ""} ${a.username || ""}`.toLowerCase().includes(term));
      listBox.innerHTML = accountRows(filtered);
      listBox.querySelectorAll("[data-account-action]").forEach(button => {
        button.onclick = async () => {
          const uid = button.dataset.uid;
          const action = button.dataset.accountAction;
          const target = accounts.find(a => a.uid === uid);
          if (!target || uid === current.uid) return;
          if (action === "block") {
            const reason = window.prompt(`Optional reason for suspending @${target.username || "student"}:`, "");
            if (reason === null) return;
            try {
              await updateDoc(doc(db, "users", uid), {
                isBlocked: true,
                blockReason: reason.trim().slice(0, 240),
                statusUpdatedAt: serverTimestamp()
              });
              target.isBlocked = true;
              target.blockReason = reason.trim().slice(0, 240);
              toast("Account suspended.");
              drawAccounts();
            } catch (error) { toast(error.message || "Unable to suspend account."); }
          } else {
            try {
              await updateDoc(doc(db, "users", uid), {
                isBlocked: false,
                blockReason: "",
                statusUpdatedAt: serverTimestamp()
              });
              target.isBlocked = false;
              target.blockReason = "";
              toast("Account reactivated.");
              drawAccounts();
            } catch (error) { toast(error.message || "Unable to reactivate account."); }
          }
        };
      });
    };
    searchBox.addEventListener("input", drawAccounts);
    drawAccounts();

    $("#announcementForm").onsubmit = async e => {
      e.preventDefault();
      const submit = e.submitter;
      if (submit) submit.disabled = true;
      const f = new FormData(e.target);
      try {
        const title = String(f.get("title") || "").trim();
        const body = String(f.get("body") || "").trim();
        if (!title || !body) throw new Error("Please enter both a title and message.");
        const createdMs = Date.now();
        const announcementRef = doc(collection(db, "announcements"));
        await setDoc(announcementRef, {
          title, body, createdMs, createdAt: serverTimestamp(), ownerUid: current.uid
        });
        // Private notifications are created only for registered users by the admin.
        for (let i = 0; i < accounts.length; i += 450) {
          const batch = writeBatch(db);
          accounts.slice(i, i + 450).forEach(account => {
            const notificationRef = doc(collection(db, "notifications"));
            batch.set(notificationRef, {
              userId: account.uid, title, body, type: "announcement",
              announcementId: announcementRef.id, read: false,
              createdMs, createdAt: serverTimestamp(), senderUid: current.uid
            });
          });
          if (accounts.length) await batch.commit();
        }
        toast(`Announcement sent to ${accounts.length} account(s).`);
        closeModal();
      } catch (error) {
        console.error("Announcement publish failed:", error);
        toast(error.message || "Unable to publish announcement.");
        if (submit) submit.disabled = false;
      }
    };
  } catch (error) {
    console.error("Admin dashboard failed:", error);
    toast(error.message || "Unable to load Admin Dashboard. Check Firestore Rules.");
  }
}

applyTheme();
setAuthMode("login");

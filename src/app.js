import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, updateProfile
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc,
  updateDoc, deleteDoc, query, where, orderBy, onSnapshot,
  serverTimestamp, limit, writeBatch
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getStorage, ref as storageRef, uploadBytes, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { firebaseConfig } from "./firebase-config.js";
import { ADMIN_UIDS } from "./admin-config.js";

const $ = id => document.getElementById(id);
let auth, db, storage, user = null, profile = {}, rooms = [];
let activeRoom = null, activeSubroom = null, activeDM = null;
let category = "foundation", page = "friends", isAdmin = false;
let unsubs = [], messageUnsub = null, subUnsub = null, roleUnsub = null, profilePostsUnsub = null;
let canRead = false, canChat = false, canManage = false;
let currentRoleId = null, currentRoleRank = 0, isRoomOwner = false;
let dmThreads = [], profilePageUser = null, editingRoleId = null, toastTimer;
const configured = firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith("YOUR_");
const MAX_IMAGE_SIZE = 3 * 1024 * 1024;

function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2600);
}
function esc(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}
function initials(value = "Y") { return esc(String(value).trim().slice(0, 1) || "Y"); }
function avatarMarkup(photoURL, name) {
  return photoURL ? `<img src="${esc(photoURL)}" alt="${esc(name || "프로필 사진")}">` : initials(name);
}
function setAvatar(id, photoURL, name) {
  const node = $(id);
  if (node) node.innerHTML = avatarMarkup(photoURL, name);
}
function listen(q, callback) {
  const unsubscribe = onSnapshot(q, callback, error => {
    console.error(error);
    toast("데이터를 불러오지 못했어. Firestore 보안 규칙을 확인해 줘.");
  });
  unsubs.push(unsubscribe);
  return unsubscribe;
}
function stopAll() {
  unsubs.forEach(unsubscribe => unsubscribe());
  unsubs = [];
  stopProfilePosts();
  stopRoomListeners();
  if (roleUnsub) roleUnsub();
  roleUnsub = null;
}
function stopRoomListeners() {
  if (messageUnsub) messageUnsub();
  if (subUnsub) subUnsub();
  messageUnsub = subUnsub = null;
}
function stopProfilePosts() {
  if (profilePostsUnsub) profilePostsUnsub();
  profilePostsUnsub = null;
}
function showPage(name, title = name) {
  page = name;
  document.querySelectorAll(".page").forEach(node => node.classList.add("hidden"));
  const target = ({
    "chat-view": "chat-view", "room-manage": "room-manage",
    "roles": "roles-page", "admin": "admin-page",
    "profile-view": "profile-view-page"
  })[name] || name + "-page";
  $(target)?.classList.remove("hidden");
  $("page-title").textContent = title;
  $("back-btn").classList.toggle("hidden", ["friends", "chats", "find", "more"].includes(name));
  document.querySelectorAll(".nav-tab").forEach(node => node.classList.toggle("active", node.dataset.page === name));
  $("top-action").classList.toggle("hidden", !["friends", "chats", "find"].includes(name));
}
function goBack() {
  if (page === "profile-view") { showPage("friends", "친구"); return; }
  if (page === "chat-view") showPage("chats", "채팅");
  else if (page === "room-manage") showPage("chat-view", "채팅방");
  else if (page === "roles") showPage("room-manage", "채팅방 관리");
  else if (page === "admin") showPage("more", "더보기");
  else showPage("chats", "채팅");
}
function getRoleRank(roleId, roleData = {}) {
  if (Number.isInteger(roleData.rank)) return roleData.rank;
  if (roleId === "owner") return 1000;
  if (roleId === "member") return 0;
  return 10;
}
function canManageRoleTarget(role) {
  return !role.system && (isAdmin || (canManage && currentRoleRank > getRoleRank(role.id, role)));
}
function canAssignRoleTarget(role) {
  return isAdmin || (canManage && currentRoleRank > getRoleRank(role.id, role));
}

async function ensureProfile(firebaseUser, signupName) {
  const userRef = doc(db, "users", firebaseUser.uid);
  const snapshot = await getDoc(userRef);
  const fallbackName = signupName || firebaseUser.displayName || firebaseUser.email.split("@")[0];
  if (!snapshot.exists()) {
    profile = {
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      displayName: fallbackName,
      handle: "user" + firebaseUser.uid.slice(0, 6),
      photoURL: "",
      createdAt: serverTimestamp()
    };
    await setDoc(userRef, profile);
  } else {
    profile = snapshot.data();
    const patch = {};
    if (!profile.uid) patch.uid = firebaseUser.uid;
    if (profile.email !== firebaseUser.email) patch.email = firebaseUser.email;
    if (!profile.displayName) patch.displayName = fallbackName;
    if (!profile.handle) patch.handle = "user" + firebaseUser.uid.slice(0, 6);
    if (!profile.photoURL) patch.photoURL = "";
    if (Object.keys(patch).length) {
      await setDoc(userRef, patch, { merge: true });
      profile = { ...profile, ...patch };
    }
  }
  await setDoc(doc(db, "userDirectory", firebaseUser.uid), {
    uid: firebaseUser.uid,
    displayName: profile.displayName,
    displayNameLower: profile.displayName.toLowerCase(),
    handle: profile.handle || "",
    photoURL: profile.photoURL || ""
  }, { merge: true });
}
function refreshOwnProfileUI() {
  $("my-name").textContent = profile.displayName || "사용자";
  $("more-name").textContent = profile.displayName || "사용자";
  $("my-handle").textContent = "@" + (profile.handle || "user");
  $("my-email").textContent = user?.email || "";
  $("more-email").textContent = user?.email || "";
  setAvatar("my-avatar", profile.photoURL, profile.displayName);
  setAvatar("more-avatar", profile.photoURL, profile.displayName);
}
async function enter(firebaseUser) {
  user = firebaseUser;
  isAdmin = ADMIN_UIDS.includes(firebaseUser.uid);
  await ensureProfile(firebaseUser);
  refreshOwnProfileUI();
  $("admin-chip").classList.toggle("hidden", !isAdmin);
  $("admin-btn").classList.toggle("hidden", !isAdmin);
  $("auth-screen").classList.add("hidden");
  $("app").classList.remove("hidden");
  await seedFoundation();
  loadRooms();
  loadFriends();
  loadDMs();
  showPage("friends", "친구");
}
async function seedFoundation() {
  if (!isAdmin) return;
  const roomRef = doc(db, "rooms", "foundation-lounge");
  const roomSnapshot = await getDoc(roomRef);
  if (!roomSnapshot.exists()) {
    await setDoc(roomRef, {
      name: "예화재단 라운지",
      description: "재단 구성원을 위한 공용 대화 공간",
      category: "foundation", visibility: "public",
      createdBy: user.uid, createdAt: serverTimestamp(),
      announcement: "예화재단 FORUM에 오신 것을 환영합니다."
    });
    await setDoc(doc(db, "rooms", "foundation-lounge", "roles", "owner"), {
      name: "방장", read: true, chat: true, manage: true, rank: 1000, system: true
    });
    await setDoc(doc(db, "rooms", "foundation-lounge", "roles", "member"), {
      name: "구성원", read: true, chat: true, manage: false, rank: 0, system: true
    });
    await setDoc(doc(db, "rooms", "foundation-lounge", "members", user.uid), {
      uid: user.uid, roleId: "owner", joinedAt: serverTimestamp()
    });
    await setDoc(doc(db, "rooms", "foundation-lounge", "subrooms", "general"), {
      name: "일반", createdAt: serverTimestamp()
    });
  } else {
    const memberRef = doc(db, "rooms", "foundation-lounge", "members", user.uid);
    if (!(await getDoc(memberRef)).exists()) {
      await setDoc(memberRef, { uid: user.uid, roleId: "owner", joinedAt: serverTimestamp() });
    }
  }
}

function loadRooms() {
  listen(query(collection(db, "rooms"), orderBy("createdAt", "desc")), snapshot => {
    rooms = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    renderRooms();
    renderDiscover();
  });
}
function renderRooms() {
  const list = $("chat-list");
  if (category === "personal") { renderDMs(); return; }
  const filtered = rooms.filter(room => room.category === category);
  list.innerHTML = filtered.length ? "" : '<p class="empty">아직 채팅방이 없어. 방 찾기에서 새 방을 만들어 봐.</p>';
  filtered.forEach(room => {
    const node = document.createElement("div");
    node.className = "room-item";
    node.innerHTML = `<div class="avatar">${initials(room.name)}</div><div class="grow"><b>${esc(room.name)}</b><small>${esc(room.description || "채팅방")} · ${room.visibility === "private" ? "초대 전용" : "공개"}</small></div><span>›</span>`;
    node.onclick = () => openRoom(room);
    list.append(node);
  });
}
function renderDiscover() {
  const search = ($("search-input").value || "").toLowerCase();
  const found = rooms.filter(room => (room.visibility === "public" || room.createdBy === user.uid)
    && (!search || room.name.toLowerCase().includes(search) || String(room.description || "").toLowerCase().includes(search)));
  $("discover-list").innerHTML = "";
  found.forEach(room => {
    const node = document.createElement("div");
    node.className = "room-item";
    node.innerHTML = `<div class="avatar">${initials(room.name)}</div><div class="grow"><b>${esc(room.name)}</b><small>${esc(room.description || "")} · ${room.category === "foundation" ? "예화재단" : "단체 채팅"}</small></div><span>›</span>`;
    node.onclick = () => joinRoom(room);
    $("discover-list").append(node);
  });
}
function renderDMs() {
  const list = $("chat-list");
  list.innerHTML = "";
  if (!dmThreads.length) {
    list.innerHTML = '<p class="empty">개인 채팅이 아직 없어. 친구 목록에서 대화를 시작해 봐.</p>';
    return;
  }
  dmThreads.forEach(thread => {
    const node = document.createElement("div");
    node.className = "room-item";
    node.innerHTML = `<div class="avatar">${avatarMarkup(thread.otherPhotoURL, thread.otherName)}</div><div class="grow"><b>${esc(thread.otherName)}</b><small>개인 채팅</small></div><span>›</span>`;
    node.onclick = () => openDM(thread);
    list.append(node);
  });
}
function loadDMs() {
  listen(query(collection(db, "dmThreads"), where("members", "array-contains", user.uid)), async snapshot => {
    const rows = [];
    for (const item of snapshot.docs) {
      const data = item.data();
      const otherUid = data.members.find(uid => uid !== user.uid);
      let other = { displayName: "사용자", photoURL: "" };
      try {
        const otherSnapshot = await getDoc(doc(db, "userDirectory", otherUid));
        if (otherSnapshot.exists()) other = otherSnapshot.data();
      } catch (error) { console.warn("상대 프로필 조회 실패", error); }
      rows.push({ id: item.id, ...data, otherUid, otherName: other.displayName, otherPhotoURL: other.photoURL || "" });
    }
    dmThreads = rows;
    if (category === "personal") renderDMs();
  });
}
function loadFriends() {
  listen(query(collection(db, "userDirectory"), limit(80)), snapshot => {
    const people = snapshot.docs.map(item => item.data()).filter(person => person.uid !== user.uid);
    $("friend-count").textContent = people.length;
    $("friend-list").innerHTML = "";
    people.forEach(person => {
      const node = document.createElement("div");
      node.className = "person";
      node.innerHTML = `<div class="avatar">${avatarMarkup(person.photoURL, person.displayName)}</div><div class="grow"><b>${esc(person.displayName)}</b><small>@${esc(person.handle || "user")}</small></div><div class="person-actions"><button class="mini-action profile-open">프로필</button><button class="mini-action dm-open">대화</button></div>`;
      node.querySelector(".profile-open").onclick = event => { event.stopPropagation(); openProfile(person); };
      node.querySelector(".dm-open").onclick = event => { event.stopPropagation(); startDM(person); };
      node.onclick = () => openProfile(person);
      $("friend-list").append(node);
    });
  });
}

async function joinRoom(room) {
  if (room.visibility === "private" && room.createdBy !== user.uid && !isAdmin) {
    toast("초대 전용 채팅방이야."); return;
  }
  const memberRef = doc(db, "rooms", room.id, "members", user.uid);
  if (!(await getDoc(memberRef)).exists()) {
    const roleSnapshot = await getDoc(doc(db, "rooms", room.id, "roles", "member"));
    if (!roleSnapshot.exists()) { toast("이 방은 초대가 필요해."); return; }
    await setDoc(memberRef, { uid: user.uid, roleId: "member", joinedAt: serverTimestamp() });
  }
  openRoom(room);
}
async function openRoom(room) {
  activeDM = null;
  activeRoom = room;
  activeSubroom = null;
  stopRoomListeners();
  if (roleUnsub) roleUnsub();
  $("subroom-bar").classList.remove("hidden");
  $("room-title").textContent = room.name;
  $("room-subtitle").textContent = room.description || "대화 공간";
  $("room-avatar").textContent = initials(room.name);
  $("room-announcement").textContent = room.announcement || "";
  $("room-announcement").classList.toggle("hidden", !room.announcement);
  showPage("chat-view", "채팅방");
  await refreshPermissions();
  if (activeRoom?.id === room.id && (canRead || canManage)) loadSubrooms();
}
async function refreshPermissions() {
  canRead = canChat = canManage = false;
  currentRoleId = null;
  currentRoleRank = 0;
  isRoomOwner = false;
  if (!activeRoom) return;
  const memberSnapshot = await getDoc(doc(db, "rooms", activeRoom.id, "members", user.uid));
  if (isAdmin) {
    canRead = canChat = canManage = true;
    currentRoleRank = 1000;
    isRoomOwner = true;
  } else if (!memberSnapshot.exists()) {
    toast("이 채팅방의 참여자가 아니야.");
    showPage("find", "방 찾기");
    return;
  } else {
    currentRoleId = memberSnapshot.data().roleId;
    const roleSnapshot = await getDoc(doc(db, "rooms", activeRoom.id, "roles", currentRoleId));
    if (roleSnapshot.exists()) {
      const role = roleSnapshot.data();
      canRead = !!role.read;
      canChat = !!role.chat;
      canManage = !!role.manage;
      currentRoleRank = getRoleRank(currentRoleId, role);
      isRoomOwner = currentRoleId === "owner";
    }
  }
  $("message-input").disabled = !canChat;
  $("send-btn").disabled = !canChat;
  $("add-subroom").classList.toggle("hidden", !canManage);
  $("delete-room").classList.toggle("hidden", !isRoomOwner && !isAdmin);
}
function loadSubrooms() {
  if (subUnsub) subUnsub();
  subUnsub = onSnapshot(query(collection(db, "rooms", activeRoom.id, "subrooms"), orderBy("createdAt", "asc")), snapshot => {
    const subrooms = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    $("subroom-list").innerHTML = "";
    subrooms.forEach(subroom => {
      const button = document.createElement("button");
      button.className = "subroom" + (activeSubroom?.id === subroom.id ? " active" : "");
      button.textContent = subroom.name;
      button.onclick = () => selectSubroom(subroom);
      $("subroom-list").append(button);
    });
    if (!activeSubroom && subrooms.length) selectSubroom(subrooms[0]);
    if (!subrooms.length) $("room-messages").innerHTML = '<div class="empty">하위 채널이 없어. 권한이 있다면 ＋ 버튼으로 추가해 줘.</div>';
  }, error => { console.error(error); toast("하위 채널을 불러오지 못했어."); });
}
async function selectSubroom(subroom) {
  activeSubroom = subroom;
  document.querySelectorAll(".subroom").forEach(button => button.classList.toggle("active", button.textContent === subroom.name));
  if (messageUnsub) messageUnsub();
  $("room-messages").innerHTML = "";
  if (!canRead) {
    $("room-messages").innerHTML = '<div class="empty">이 공간을 열람할 권한이 없어.</div>';
    return;
  }
  messageUnsub = onSnapshot(query(
    collection(db, "rooms", activeRoom.id, "subrooms", subroom.id, "messages"),
    orderBy("createdAt", "asc"), limit(150)
  ), snapshot => {
    const box = $("room-messages");
    box.innerHTML = "";
    snapshot.docs.forEach(item => {
      const message = item.data();
      const node = document.createElement("div");
      node.className = "msg" + (message.uid === user.uid ? " mine" : "");
      node.innerHTML = `<div class="avatar">${avatarMarkup(message.photoURL, message.displayName)}</div><div class="msg-content"><div class="msg-author">${esc(message.displayName)}</div><div class="bubble">${esc(message.text)}</div><div class="msg-time">${message.createdAt?.toDate ? message.createdAt.toDate().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : ""}</div></div>`;
      box.append(node);
    });
    if (!snapshot.size) box.innerHTML = '<div class="empty">첫 메시지를 남겨보세요.</div>';
    box.scrollTop = box.scrollHeight;
  }, error => { console.error(error); toast("메시지를 읽을 권한이 없어."); });
}
async function addSubroom() {
  if (!activeRoom || (!canManage && !isAdmin)) { toast("하위 채널 생성 권한이 없어."); return; }
  const name = prompt("새 하위 채널 이름");
  if (!name?.trim()) return;
  try {
    await addDoc(collection(db, "rooms", activeRoom.id, "subrooms"), {
      name: name.trim().slice(0, 30), createdAt: serverTimestamp(), createdBy: user.uid
    });
    toast("하위 채널을 추가했어.");
  } catch (error) { console.error(error); toast("하위 채널을 추가할 권한이 없어."); }
}

async function renderDMMessages(rows) {
  const box = $("room-messages");
  box.innerHTML = "";
  rows.forEach(message => {
    const node = document.createElement("div");
    node.className = "msg" + (message.uid === user.uid ? " mine" : "");
    node.innerHTML = `<div class="avatar">${avatarMarkup(message.photoURL, message.displayName)}</div><div class="msg-content"><div class="msg-author">${esc(message.displayName)}</div><div class="bubble">${esc(message.text)}</div></div>`;
    box.append(node);
  });
  box.scrollTop = box.scrollHeight;
}
async function openDM(thread) {
  activeDM = thread;
  activeRoom = null;
  activeSubroom = null;
  canChat = canRead = true;
  $("subroom-bar").classList.add("hidden");
  $("room-title").textContent = thread.otherName;
  $("room-subtitle").textContent = "개인 채팅";
  $("room-avatar").innerHTML = avatarMarkup(thread.otherPhotoURL, thread.otherName);
  $("room-announcement").classList.add("hidden");
  $("message-input").disabled = false;
  $("send-btn").disabled = false;
  showPage("chat-view", "개인 채팅");
  stopRoomListeners();
  if (roleUnsub) roleUnsub();
  messageUnsub = onSnapshot(query(
    collection(db, "dmThreads", thread.id, "messages"), orderBy("createdAt", "asc"), limit(150)
  ), snapshot => renderDMMessages(snapshot.docs.map(item => item.data())), error => {
    console.error(error); toast("개인 메시지를 불러오지 못했어.");
  });
}
async function sendMessage(event) {
  event.preventDefault();
  const text = $("message-input").value.trim();
  if (!text) return;
  try {
    const message = {
      uid: user.uid, displayName: profile.displayName,
      photoURL: profile.photoURL || "", text, createdAt: serverTimestamp()
    };
    if (activeDM) {
      await addDoc(collection(db, "dmThreads", activeDM.id, "messages"), message);
    } else if (activeRoom && activeSubroom && canChat) {
      await addDoc(collection(db, "rooms", activeRoom.id, "subrooms", activeSubroom.id, "messages"), message);
    } else return;
    $("message-input").value = "";
  } catch (error) { console.error(error); toast("메시지를 보낼 수 없어. 권한을 확인해 줘."); }
}
async function createRoom(event) {
  event.preventDefault();
  const name = $("room-name").value.trim();
  const roomCategory = $("room-category").value;
  const visibility = $("room-visibility").value;
  if (!name) return;
  if (roomCategory === "foundation" && !isAdmin) {
    toast("예화재단 채팅방은 플랫폼 관리자만 만들 수 있어."); return;
  }
  try {
    const roomRef = await addDoc(collection(db, "rooms"), {
      name, description: $("room-desc").value.trim(), category: roomCategory,
      visibility, createdBy: user.uid, createdAt: serverTimestamp()
    });
    await setDoc(doc(db, "rooms", roomRef.id, "roles", "owner"), {
      name: "방장", read: true, chat: true, manage: true, rank: 1000, system: true
    });
    await setDoc(doc(db, "rooms", roomRef.id, "roles", "member"), {
      name: "구성원", read: true, chat: true, manage: false, rank: 0, system: true
    });
    await setDoc(doc(db, "rooms", roomRef.id, "members", user.uid), {
      uid: user.uid, roleId: "owner", joinedAt: serverTimestamp()
    });
    await setDoc(doc(db, "rooms", roomRef.id, "subrooms", "general"), {
      name: "일반", createdAt: serverTimestamp(), createdBy: user.uid
    });
    $("room-dialog").close();
    $("room-form").reset();
    toast("채팅방을 만들었어!");
    openRoom({ id: roomRef.id, name, category: roomCategory, visibility, createdBy: user.uid });
  } catch (error) { console.error(error); toast("채팅방 생성에 실패했어. Firestore Rules를 확인해 줘."); }
}

function openRoleDialog(role = null) {
  editingRoleId = role?.id || null;
  $("role-dialog-title").textContent = role ? "역할 수정" : "역할 추가";
  $("role-name").value = role?.name || "";
  $("role-rank").value = role ? getRoleRank(role.id, role) : Math.max(0, currentRoleRank - 10);
  $("role-rank").max = String(Math.max(0, currentRoleRank - 1));
  $("perm-read").checked = role ? !!role.read : true;
  $("perm-chat").checked = role ? !!role.chat : true;
  $("perm-manage").checked = role ? !!role.manage : false;
  $("role-dialog").showModal();
}
async function showRoles() {
  showPage("roles", "역할 관리");
  if (roleUnsub) roleUnsub();
  roleUnsub = onSnapshot(collection(db, "rooms", activeRoom.id, "roles"), snapshot => {
    const roles = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
      .filter(role => role.archived !== true)
      .sort((a, b) => getRoleRank(b.id, b) - getRoleRank(a.id, a));
    const box = $("roles-list");
    box.innerHTML = "";
    roles.forEach(role => {
      const rank = getRoleRank(role.id, role);
      const canEdit = canManageRoleTarget(role);
      const node = document.createElement("div");
      node.className = "role-item";
      node.innerHTML = `<div class="role-item-head"><div><b>${esc(role.name)}</b><small>순위 ${rank}${role.system ? " · 기본 역할" : ""}</small></div><div class="role-actions">${canEdit ? '<button class="mini-action role-edit">수정</button><button class="mini-action danger-text role-delete">삭제</button>' : '<span class="locked-label">보호됨</span>'}</div></div><p>${role.read ? "열람" : "열람 불가"} · ${role.chat ? "채팅" : "채팅 불가"} · ${role.manage ? "권한 관리" : "관리 불가"}</p>`;
      if (canEdit) {
        node.querySelector(".role-edit").onclick = () => openRoleDialog(role);
        node.querySelector(".role-delete").onclick = () => deleteRole(role);
      }
      box.append(node);
    });
  }, error => { console.error(error); toast("역할 목록을 불러오지 못했어."); });
}
async function saveRole(event) {
  event.preventDefault();
  const name = $("role-name").value.trim();
  const rank = Number($("role-rank").value);
  const permissions = {
    read: $("perm-read").checked,
    chat: $("perm-chat").checked,
    manage: $("perm-manage").checked
  };
  if (!name || !Number.isInteger(rank) || rank < 0 || rank >= currentRoleRank) {
    toast("역할 순위는 내 권한 순위보다 낮은 정수여야 해."); return;
  }
  if (!isAdmin && ((permissions.read && !canRead) || (permissions.chat && !canChat) || (permissions.manage && !canManage))) {
    toast("내 역할보다 높은 권한을 다른 역할에 부여할 수 없어."); return;
  }
  try {
    const payload = { name, ...permissions, rank, system: false, updatedAt: serverTimestamp() };
    if (editingRoleId) {
      const roleSnapshot = await getDoc(doc(db, "rooms", activeRoom.id, "roles", editingRoleId));
      if (!roleSnapshot.exists()) throw new Error("역할을 찾을 수 없어.");
      const oldRole = { id: editingRoleId, ...roleSnapshot.data() };
      if (!canManageRoleTarget(oldRole)) throw new Error("상위 또는 기본 역할은 수정할 수 없어.");
      await updateDoc(doc(db, "rooms", activeRoom.id, "roles", editingRoleId), payload);
    } else {
      await addDoc(collection(db, "rooms", activeRoom.id, "roles"), { ...payload, createdAt: serverTimestamp() });
    }
    $("role-dialog").close();
    $("role-form").reset();
    editingRoleId = null;
    toast("역할을 저장했어.");
  } catch (error) { console.error(error); toast(error.message || "역할 저장에 실패했어."); }
}
async function deleteRole(role) {
  if (!canManageRoleTarget(role)) { toast("상위 역할이나 기본 역할은 삭제할 수 없어."); return; }
  if (!confirm(`'${role.name}' 역할을 삭제할까? 이 역할을 사용하는 참여자는 기본 구성원 역할로 변경돼.`)) return;
  try {
    const members = await getDocs(query(collection(db, "rooms", activeRoom.id, "members"), where("roleId", "==", role.id)));
    const defaultRole = await getDoc(doc(db, "rooms", activeRoom.id, "roles", "member"));
    if (!defaultRole.exists()) { toast("기본 구성원 역할이 없어 삭제를 진행할 수 없어."); return; }
    for (const member of members.docs) {
      await updateDoc(member.ref, { roleId: "member" });
    }
    // Archive rather than physically remove the role so old assignments cannot
    // become dangling references if the client loses connection mid-operation.
    await updateDoc(doc(db, "rooms", activeRoom.id, "roles", role.id), {
      archived: true, archivedAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    toast("역할을 삭제했어. 기존 참여자는 구성원 역할로 변경했어.");
  } catch (error) { console.error(error); toast("역할을 삭제할 수 없어. 권한을 확인해 줘."); }
}
async function manageMember() {
  if (!canManage && !isAdmin) { toast("참여자 관리 권한이 없어."); return; }
  const nickname = prompt("추가하거나 역할을 변경할 사용자의 닉네임");
  if (!nickname?.trim()) return;
  try {
    const found = await getDocs(query(collection(db, "userDirectory"), where("displayNameLower", "==", nickname.trim().toLowerCase()), limit(2)));
    if (found.size !== 1) { toast(found.empty ? "사용자를 찾지 못했어." : "동일한 닉네임이 여러 명 있어."); return; }
    const target = found.docs[0].data();
    const roleSnapshot = await getDocs(collection(db, "rooms", activeRoom.id, "roles"));
    const assignable = roleSnapshot.docs.map(item => ({ id: item.id, ...item.data() }))
      .filter(role => role.archived !== true && canAssignRoleTarget(role));
    if (!assignable.length) { toast("부여할 수 있는 하위 역할이 없어."); return; }
    const options = assignable.map(role => `${role.id}: ${role.name} (순위 ${getRoleRank(role.id, role)})`).join("\n");
    const roleId = prompt("부여할 역할 ID를 입력해 줘.\n" + options, "member");
    if (!roleId || !assignable.some(role => role.id === roleId)) { toast("부여할 수 없는 역할이야."); return; }
    await setDoc(doc(db, "rooms", activeRoom.id, "members", target.uid), {
      uid: target.uid, roleId, joinedAt: serverTimestamp()
    });
    toast(target.displayName + "님의 역할을 변경했어.");
  } catch (error) { console.error(error); toast("참여자 관리에 실패했어."); }
}

async function saveProfile(event) {
  event.preventDefault();
  const displayName = $("profile-name").value.trim();
  const handle = $("profile-handle").value.trim().replace(/^@/, "");
  const file = $("profile-photo").files[0];
  if (!displayName) return;
  if (file && !validateImage(file)) return;
  try {
    let photoURL = profile.photoURL || "";
    if (file) {
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const imageRef = storageRef(storage, `avatars/${user.uid}/profile.${extension}`);
      await uploadBytes(imageRef, file, { contentType: file.type });
      photoURL = await getDownloadURL(imageRef);
    }
    await updateDoc(doc(db, "users", user.uid), { displayName, handle, photoURL });
    await setDoc(doc(db, "userDirectory", user.uid), {
      uid: user.uid, displayName, displayNameLower: displayName.toLowerCase(), handle, photoURL
    }, { merge: true });
    try { await updateProfile(user, { displayName, photoURL: photoURL || null }); }
    catch (authProfileError) { console.warn("Firebase Auth 프로필 동기화 생략", authProfileError); }
    profile = { ...profile, displayName, handle, photoURL };
    refreshOwnProfileUI();
    $("profile-dialog").close();
    $("profile-form").reset();
    toast("프로필을 저장했어.");
  } catch (error) { console.error(error); toast("프로필 저장에 실패했어. Firebase Storage 설정을 확인해 줘."); }
}
function validateImage(file) {
  if (!file.type.match(/^image\/(jpeg|png|webp)$/)) { toast("JPG, PNG, WEBP 이미지만 사용할 수 있어."); return false; }
  if (file.size > MAX_IMAGE_SIZE) { toast("이미지는 3MB 이하로 올려 줘."); return false; }
  return true;
}
async function openProfile(person) {
  profilePageUser = person;
  stopProfilePosts();
  setAvatar("profile-page-avatar", person.photoURL, person.displayName);
  $("profile-page-name").textContent = person.displayName || "사용자";
  $("profile-page-handle").textContent = "@" + (person.handle || "user");
  const isOwn = person.uid === user.uid;
  $("post-form-wrap").classList.toggle("hidden", !isOwn);
  $("profile-page-dm").classList.toggle("hidden", isOwn);
  showPage("profile-view", isOwn ? "내 프로필" : "프로필");
  $("profile-page-dm").onclick = () => startDM(person);
  profilePostsUnsub = onSnapshot(query(
    collection(db, "users", person.uid, "posts"), orderBy("createdAt", "desc"), limit(50)
  ), snapshot => {
    const box = $("profile-posts-list");
    box.innerHTML = "";
    if (!snapshot.size) { box.innerHTML = '<div class="empty">아직 게시물이 없어.</div>'; return; }
    snapshot.docs.forEach(item => {
      const post = item.data();
      const node = document.createElement("article");
      node.className = "post-card";
      node.innerHTML = `<div class="post-meta"><b>${esc(person.displayName)}</b><small>${post.createdAt?.toDate ? post.createdAt.toDate().toLocaleString("ko-KR") : "방금"}</small></div><p>${esc(post.text || "")}</p>${post.imageURL ? `<img class="post-image" src="${esc(post.imageURL)}" alt="게시물 이미지">` : ""}${isOwn ? '<button class="mini-action danger-text post-delete">게시물 삭제</button>' : ""}`;
      if (isOwn) node.querySelector(".post-delete").onclick = () => deletePost(item.id, post);
      box.append(node);
    });
  }, error => { console.error(error); toast("게시물을 불러오지 못했어."); });
}
async function deletePost(postId, post) {
  if (!profilePageUser || profilePageUser.uid !== user.uid) return;
  if (!confirm("이 게시물을 삭제할까?")) return;
  try {
    if (post.imagePath) {
      try { await deleteObject(storageRef(storage, post.imagePath)); } catch (error) { console.warn("게시물 이미지 삭제 생략", error); }
    }
    await deleteDoc(doc(db, "users", user.uid, "posts", postId));
    toast("게시물을 삭제했어.");
  } catch (error) { console.error(error); toast("게시물을 삭제하지 못했어."); }
}
async function uploadPost(event) {
  event.preventDefault();
  if (!profilePageUser || profilePageUser.uid !== user.uid) return;
  const text = $("post-text").value.trim();
  const file = $("post-image").files[0];
  if (!text && !file) { toast("내용이나 이미지를 입력해 줘."); return; }
  if (file && !validateImage(file)) return;
  const postRef = doc(collection(db, "users", user.uid, "posts"));
  let imageURL = "", imagePath = "";
  try {
    if (file) {
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      imagePath = `posts/${user.uid}/${postRef.id}.${extension}`;
      const imageRef = storageRef(storage, imagePath);
      await uploadBytes(imageRef, file, { contentType: file.type });
      imageURL = await getDownloadURL(imageRef);
    }
    await setDoc(postRef, {
      uid: user.uid, displayName: profile.displayName,
      text, imageURL, imagePath, createdAt: serverTimestamp()
    });
    $("post-form").reset();
    toast("게시물을 올렸어!");
  } catch (error) {
    console.error(error);
    if (imagePath) { try { await deleteObject(storageRef(storage, imagePath)); } catch {} }
    toast("게시물을 올리지 못했어. Firestore와 Storage 규칙을 확인해 줘.");
  }
}

async function saveNotice(event) {
  event.preventDefault();
  if (!canManage && !isAdmin) { toast("공지 관리 권한이 없어."); return; }
  const announcement = $("notice-text").value.trim();
  try {
    await updateDoc(doc(db, "rooms", activeRoom.id), { announcement });
    activeRoom.announcement = announcement;
    $("room-announcement").textContent = announcement;
    $("room-announcement").classList.toggle("hidden", !announcement);
    $("notice-dialog").close();
    toast("공지를 저장했어.");
  } catch (error) { console.error(error); toast("공지 저장에 실패했어."); }
}
async function leaveRoom() {
  if (!activeRoom || !confirm("이 채팅방에서 나갈까?")) return;
  if (isRoomOwner || isAdmin) { toast("방장 계정은 방을 나가기 전에 방을 삭제하거나 방장을 변경해야 해."); return; }
  try {
    await deleteDoc(doc(db, "rooms", activeRoom.id, "members", user.uid));
    showPage("chats", "채팅");
    toast("채팅방에서 나왔어.");
  } catch (error) { console.error(error); toast("채팅방에서 나가지 못했어."); }
}
async function commitDeleteRefs(refs) {
  for (let index = 0; index < refs.length; index += 450) {
    const batch = writeBatch(db);
    refs.slice(index, index + 450).forEach(reference => batch.delete(reference));
    await batch.commit();
  }
}
async function deleteRoomCascade() {
  if (!activeRoom || (!isRoomOwner && !isAdmin)) { toast("채팅방 삭제는 방장 또는 플랫폼 관리자만 할 수 있어."); return; }
  if (!confirm(`'${activeRoom.name}' 채팅방과 모든 하위 채널·메시지를 삭제할까? 이 작업은 되돌릴 수 없어.`)) return;
  const roomId = activeRoom.id;
  try {
    const deleteRefs = [];
    const members = await getDocs(collection(db, "rooms", roomId, "members"));
    const roles = await getDocs(collection(db, "rooms", roomId, "roles"));
    const subrooms = await getDocs(collection(db, "rooms", roomId, "subrooms"));
    let ownMemberRef = null;
    for (const subroom of subrooms.docs) {
      const messages = await getDocs(collection(db, "rooms", roomId, "subrooms", subroom.id, "messages"));
      messages.docs.forEach(item => deleteRefs.push(item.ref));
      deleteRefs.push(subroom.ref);
    }
    members.docs.forEach(item => {
      if (item.id === user.uid) ownMemberRef = item.ref;
      else deleteRefs.push(item.ref);
    });
    roles.docs.forEach(item => deleteRefs.push(item.ref));
    await commitDeleteRefs(deleteRefs);
    // Keep the owner's membership until the parent room document is deleted;
    // the owner membership itself is then removed with the self-delete rule.
    await deleteDoc(doc(db, "rooms", roomId));
    if (ownMemberRef) await deleteDoc(ownMemberRef);
    stopRoomListeners();
    activeRoom = activeSubroom = null;
    showPage("chats", "채팅");
    toast("채팅방과 하위 데이터가 삭제됐어.");
  } catch (error) { console.error(error); toast("삭제에 실패했어. 권한 규칙 또는 데이터 양을 확인해 줘."); }
}

function init() {
  if (!configured) {
    $("auth-submit").disabled = true;
    $("auth-error").textContent = "src/firebase-config.js에 Firebase 설정을 입력해 줘.";
    return;
  }
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  storage = getStorage(app);
  onAuthStateChanged(auth, firebaseUser => {
    if (firebaseUser) {
      enter(firebaseUser).catch(error => { console.error(error); toast("계정 정보를 불러오지 못했어. Console 오류를 확인해 줘."); });
    } else {
      stopAll();
      user = null;
      $("auth-screen").classList.remove("hidden");
      $("app").classList.add("hidden");
    }
  });
}

function authMode(mode) {
  $("login-tab").classList.toggle("active", mode === "login");
  $("signup-tab").classList.toggle("active", mode === "signup");
  $("signup-name-wrap").classList.toggle("hidden", mode !== "signup");
  $("auth-submit").textContent = mode === "login" ? "로그인" : "회원가입";
  $("auth-form").dataset.mode = mode;
}
$("login-tab").onclick = () => authMode("login");
$("signup-tab").onclick = () => authMode("signup");
$("auth-form").onsubmit = async event => {
  event.preventDefault();
  $("auth-error").textContent = "";
  try {
    if ($("auth-form").dataset.mode === "signup") {
      const credential = await createUserWithEmailAndPassword(auth, $("auth-email").value, $("auth-password").value);
      await updateProfile(credential.user, { displayName: $("auth-name").value.trim() });
    } else {
      await signInWithEmailAndPassword(auth, $("auth-email").value, $("auth-password").value);
    }
  } catch (error) { $("auth-error").textContent = error.message; }
};

document.querySelectorAll(".nav-tab").forEach(button => button.onclick = () => {
  showPage(button.dataset.page, ({ friends: "친구", chats: "채팅", find: "방 찾기", more: "더보기" })[button.dataset.page]);
});
$("back-btn").onclick = goBack;
$("top-action").onclick = () => {
  if (page === "chats" || page === "find") $("room-dialog").showModal();
  else if (page === "friends") $("dm-dialog").showModal();
};
document.querySelectorAll("[data-category]").forEach(button => button.onclick = () => {
  category = button.dataset.category;
  document.querySelectorAll("[data-category]").forEach(item => item.classList.toggle("active", item === button));
  renderRooms();
});
$("new-room").onclick = () => $("room-dialog").showModal();
$("new-dm").onclick = () => $("dm-dialog").showModal();
$("add-subroom").onclick = addSubroom;
$("message-form").onsubmit = sendMessage;
$("room-form").onsubmit = createRoom;
$("dm-form").onsubmit = async event => {
  event.preventDefault();
  const name = $("dm-name").value.trim().toLowerCase();
  const found = await getDocs(query(collection(db, "userDirectory"), where("displayNameLower", "==", name), limit(2)));
  if (found.empty) { toast("사용자를 찾지 못했어."); return; }
  if (found.size > 1) { toast("닉네임이 중복돼. 친구 목록에서 선택해 줘."); return; }
  $("dm-dialog").close();
  startDM(found.docs[0].data());
};
$("profile-form").onsubmit = saveProfile;
$("role-form").onsubmit = saveRole;
$("notice-form").onsubmit = saveNotice;
$("post-form").onsubmit = uploadPost;
$("profile-photo").onchange = () => {
  const file = $("profile-photo").files[0];
  if (file && validateImage(file)) $("profile-photo-name").textContent = file.name;
};
$("profile-btn").onclick = $("edit-profile").onclick = () => {
  $("profile-name").value = profile.displayName || "";
  $("profile-handle").value = profile.handle || "";
  $("profile-photo").value = "";
  $("profile-photo-name").textContent = profile.photoURL ? "현재 사진 유지" : "선택된 사진 없음";
  $("profile-dialog").showModal();
};
$("profile-posts-btn").onclick = $("my-posts-btn").onclick = () => openProfile({
  uid: user.uid, displayName: profile.displayName,
  handle: profile.handle, photoURL: profile.photoURL || ""
});
$("room-menu").onclick = () => {
  if (activeDM) { toast("개인 채팅 설정은 아직 준비 중이야."); return; }
  showPage("room-manage", "채팅방 관리");
  $("manage-room-info").innerHTML = `<div class="admin-card"><b>${esc(activeRoom.name)}</b><p>${esc(activeRoom.description || "")}</p><small>${activeRoom.visibility === "private" ? "초대 전용" : "공개 채팅방"}</small></div>`;
};
$("profile-page-dm").onclick = () => {};
$("manage-members").onclick = manageMember;
$("manage-roles").onclick = () => {
  if (!canManage && !isAdmin) { toast("권한 관리 권한이 없어."); return; }
  showRoles();
};
$("create-role").onclick = () => {
  if (!canManage && !isAdmin) { toast("권한 관리 권한이 없어."); return; }
  openRoleDialog();
};
$("manage-notice").onclick = () => {
  if (!canManage && !isAdmin) { toast("공지 관리 권한이 없어."); return; }
  $("notice-text").value = activeRoom.announcement || "";
  $("notice-dialog").showModal();
};
$("leave-room").onclick = leaveRoom;
$("delete-room").onclick = deleteRoomCascade;
$("admin-btn").onclick = () => {
  if (!isAdmin) return;
  showPage("admin", "관리자 센터");
  $("admin-status").textContent = "관리자 인증 완료 · " + user.uid;
};
$("admin-rooms").onclick = () => toast("전체 채팅방 관리는 다음 확장 단계에서 연결할 수 있어.");
$("admin-users").onclick = () => toast("사용자 관리 기능은 다음 확장 단계에서 연결할 수 있어.");
$("settings-btn").onclick = () => toast("알림 및 화면 설정은 다음 확장 단계에서 연결할 수 있어.");
$("logout-btn").onclick = () => signOut(auth);
$("search-input").oninput = renderDiscover;
$("attach-btn").onclick = () => toast("메시지 파일 첨부는 다음 확장 단계에서 연결할 수 있어.");
document.querySelectorAll("[data-close]").forEach(button => button.onclick = () => $(button.dataset.close).close());

async function startDM(person) {
  const ids = [user.uid, person.uid].sort();
  const threadId = ids.join("_");
  try {
    const threadRef = doc(db, "dmThreads", threadId);
    if (!(await getDoc(threadRef)).exists()) {
      await setDoc(threadRef, { members: ids, createdAt: serverTimestamp() });
    }
    const thread = {
      id: threadId, members: ids, otherUid: person.uid,
      otherName: person.displayName, otherPhotoURL: person.photoURL || ""
    };
    category = "personal";
    document.querySelectorAll("[data-category]").forEach(node => node.classList.toggle("active", node.dataset.category === "personal"));
    showPage("chats", "채팅");
    openDM(thread);
  } catch (error) { console.error(error); toast("개인 채팅을 시작하지 못했어."); }
}
init();

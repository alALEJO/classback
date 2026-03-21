const $ = (id) => document.getElementById(id);

const state = {
  token: null,
  class: null,
  chats: [],
  activeChatId: null,
};

function fmtDate(ts) {
  if (ts == null || ts === "") return "";
  const ms = typeof ts === "string" ? Number(ts) : ts;
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString();
}

function bytes(n) {
  const v = typeof n === "string" ? Number(n) : n;
  if (!Number.isFinite(v)) return "";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let size = v;
  while (size >= 1024 && i < units.length - 1) {
    size /= 1024;
    i++;
  }
  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function setAlert(el, msg) {
  if (!msg) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.classList.remove("hidden");
  el.textContent = msg;
}

async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth && state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP_${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function apiUpload(chatId, file) {
  const fd = new FormData();
  fd.append("image", file);
  const res = await fetch(`/api/chats/${encodeURIComponent(chatId)}/images`, {
    method: "POST",
    headers: { Authorization: `Bearer ${state.token}` },
    body: fd,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP_${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function showAuth() {
  $("authCard").classList.remove("hidden");
  $("appLayout").classList.add("hidden");
  $("logoutBtn").classList.add("hidden");
  $("classPill").classList.add("hidden");
  $("brandSub").textContent = "Chats con imágenes";
}

function showApp() {
  $("authCard").classList.add("hidden");
  $("appLayout").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");
  $("classPill").classList.remove("hidden");
  $("classPill").textContent = `Clase: ${state.class?.name || ""} · ID ${state.class?.id || ""}`;
  $("brandSub").textContent = state.class?.name || "Clase";
}

function activateTab(which) {
  const loginActive = which === "login";
  $("tabLogin").classList.toggle("active", loginActive);
  $("tabCreate").classList.toggle("active", !loginActive);
  $("panelLogin").classList.toggle("hidden", !loginActive);
  $("panelCreate").classList.toggle("hidden", loginActive);
  setAlert($("loginAlert"), "");
  setAlert($("createAlert"), "");
}

function renderChats() {
  const list = $("chatList");
  list.innerHTML = "";
  if (!state.chats.length) {
    const div = document.createElement("div");
    div.className = "muted small";
    div.style.padding = "10px 12px";
    div.textContent = "No hay chats. Crea uno arriba.";
    list.appendChild(div);
    return;
  }
  for (const chat of state.chats) {
    const item = document.createElement("div");
    item.className = "chatItem" + (chat.id === state.activeChatId ? " active" : "");
    item.onclick = () => selectChat(chat.id);
    const t = document.createElement("div");
    t.className = "chatItemTitle";
    t.textContent = chat.title;
    const m = document.createElement("div");
    m.className = "chatItemMeta";
    m.textContent = fmtDate(chat.created_at);
    item.appendChild(t);
    item.appendChild(m);
    list.appendChild(item);
  }
}

function setActiveChatUI(chat) {
  if (!chat) {
    $("chatTitle").textContent = "Selecciona un chat";
    $("chatMeta").textContent = "";
    $("uploadInput").value = "";
    $("gallery").innerHTML = "";
    $("emptyState").classList.add("hidden");
    return;
  }
  $("chatTitle").textContent = chat.title;
  $("chatMeta").textContent = `Creado: ${fmtDate(chat.created_at)}`;
}

function renderImages(images) {
  const g = $("gallery");
  g.innerHTML = "";
  $("emptyState").classList.toggle("hidden", images.length !== 0);
  for (const img of images) {
    const card = document.createElement("div");
    card.className = "imgCard";
    const elImg = document.createElement("img");
    elImg.loading = "lazy";
    elImg.src = img.url;
    elImg.alt = img.original_name;
    const meta = document.createElement("div");
    meta.className = "imgMeta";
    const name = document.createElement("div");
    name.className = "imgName";
    name.title = img.original_name;
    name.textContent = img.original_name;
    const sub = document.createElement("div");
    sub.className = "imgSub";
    sub.textContent = `${bytes(img.size_bytes)} · ${fmtDate(img.created_at)}`;
    meta.appendChild(name);
    meta.appendChild(sub);
    card.appendChild(elImg);
    card.appendChild(meta);
    g.appendChild(card);
  }
}

async function refreshChats({ keepSelection = true } = {}) {
  const { chats } = await api("/api/chats");
  state.chats = chats;
  if (!keepSelection || !state.activeChatId || !state.chats.some((c) => c.id === state.activeChatId)) {
    state.activeChatId = state.chats[0]?.id || null;
  }
  renderChats();
  if (state.activeChatId) await selectChat(state.activeChatId, { silent: true });
  else setActiveChatUI(null);
}

async function selectChat(chatId, { silent = false } = {}) {
  state.activeChatId = chatId;
  renderChats();
  const chat = state.chats.find((c) => c.id === chatId);
  setActiveChatUI(chat);
  if (!chat) return;
  if (!silent) setAlert($("appAlert"), "");
  const data = await api(`/api/chats/${encodeURIComponent(chatId)}/images`);
  renderImages(data.images || []);
}

async function bootIfLoggedIn() {
  const token = localStorage.getItem("token");
  if (!token) return showAuth();
  state.token = token;
  try {
    const me = await api("/api/me", { auth: true });
    state.class = me.class;
    showApp();
    await refreshChats({ keepSelection: false });
  } catch {
    localStorage.removeItem("token");
    state.token = null;
    state.class = null;
    showAuth();
  }
}

// Tabs
$("tabLogin").onclick = () => activateTab("login");
$("tabCreate").onclick = () => activateTab("create");

// Auth actions
$("loginBtn").onclick = async () => {
  setAlert($("loginAlert"), "");
  const classId = $("loginClassId").value.trim();
  const password = $("loginPassword").value;
  try {
    const data = await api("/api/login", { method: "POST", auth: false, body: { classId, password } });
    state.token = data.token;
    state.class = data.class;
    localStorage.setItem("token", state.token);
    showApp();
    await refreshChats({ keepSelection: false });
  } catch (e) {
    setAlert($("loginAlert"), prettyError(e));
  }
};

$("createBtn").onclick = async () => {
  setAlert($("createAlert"), "");
  $("createHint").textContent = "";
  const name = $("createName").value.trim();
  const password = $("createPassword").value;
  try {
    const data = await api("/api/classes", { method: "POST", auth: false, body: { name, password } });
    $("createHint").textContent = `Clase creada. Tu ID es: ${data.classId}`;
    $("loginClassId").value = data.classId;
    $("loginPassword").value = password;
    activateTab("login");
  } catch (e) {
    setAlert($("createAlert"), prettyError(e));
  }
};

$("logoutBtn").onclick = () => {
  localStorage.removeItem("token");
  state.token = null;
  state.class = null;
  state.chats = [];
  state.activeChatId = null;
  showAuth();
};

// Chat creation
$("newChatBtn").onclick = async () => {
  setAlert($("appAlert"), "");
  const title = $("newChatTitle").value.trim();
  if (!title) return setAlert($("appAlert"), "Escribe un título para el chat.");
  try {
    await api("/api/chats", { method: "POST", body: { title } });
    $("newChatTitle").value = "";
    await refreshChats({ keepSelection: false });
  } catch (e) {
    setAlert($("appAlert"), prettyError(e));
  }
};

// Upload
$("uploadInput").addEventListener("change", async (ev) => {
  setAlert($("appAlert"), "");
  const file = ev.target.files?.[0];
  if (!file) return;
  if (!state.activeChatId) {
    ev.target.value = "";
    return setAlert($("appAlert"), "Selecciona un chat primero.");
  }
  try {
    await apiUpload(state.activeChatId, file);
    ev.target.value = "";
    await selectChat(state.activeChatId, { silent: true });
  } catch (e) {
    ev.target.value = "";
    setAlert($("appAlert"), prettyError(e));
  }
});

function prettyError(e) {
  const code = String(e?.message || "error");
  if (code === "class_not_found") return "No existe una clase con ese ID.";
  if (code === "invalid_credentials") return "Clave incorrecta.";
  if (code === "weak_password") return "Clave muy corta (mínimo 4 caracteres).";
  if (code === "missing_name") return "Falta el nombre de la clase.";
  if (code === "missing_title") return "Falta el título del chat.";
  if (code === "only_images_allowed") return "Solo se permiten imágenes.";
  if (code === "file_too_large") return "La imagen es demasiado grande (máx 10MB).";
  if (code.startsWith("HTTP_")) return `Error ${code.replace("HTTP_", "")}.`;
  return "Ocurrió un error. Revisa los datos e inténtalo de nuevo.";
}

activateTab("login");
bootIfLoggedIn();


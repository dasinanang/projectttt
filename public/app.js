const $ = (selector) => document.querySelector(selector);
const state = { users: [], userId: null, items: [], picked: null, editingItem: null };

const isAdmin = () =>
  state.users.find((u) => u.user_id === state.userId)?.role === "admin";

const localDate = (d = new Date()) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  kids.flat().forEach((kid) => node.append(kid));
  return node;
}

let toastTimer;
function toast(message, type = "ok") {
  const t = $("#toast");
  t.textContent = message;
  t.className = `${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 4000);
}

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Terjadi kesalahan pada server");
  return data;
}

// ---------- Data ----------
async function loadUsers() {
  state.users = await api("/users");
  const select = $("#user");
  select.replaceChildren(
    ...state.users.map((u) =>
      el("option", { value: u.user_id }, u.role === "admin" ? `${u.name} (admin)` : u.name)
    )
  );
  state.userId = Number(select.value);
  syncAdminUI();
}

function syncAdminUI() {
  const admin = isAdmin();
  $("#btn-add-item").hidden = !admin;
  $("#th-borrower").hidden = !admin;
  $("#loan-h").textContent = admin ? "Semua peminjaman lab" : "Peminjaman saya";
}

async function loadItems() {
  state.items = await api("/items");
  const categories = [...new Set(state.items.map((i) => i.category))].sort();
  const select = $("#category");
  const current = select.value;
  select.replaceChildren(
    el("option", { value: "" }, "Semua kategori"),
    ...categories.map((c) => el("option", { value: c }, c))
  );
  select.value = categories.includes(current) ? current : "";
  renderItems();
}

async function loadLoans() {
  const endpoint = isAdmin() ? "/loans" : `/loans?user_id=${state.userId}`;
  const loans = await api(endpoint);
  renderLoans(loans);
}

const refresh = () => Promise.all([loadItems(), loadLoans()]);

// ---------- Tampilan ----------
function renderItems() {
  const box = $("#alat");
  const category = $("#category").value;
  const list = state.items.filter((i) => !category || i.category === category);
  const admin = isAdmin();
  box.replaceChildren();
  box.setAttribute("aria-busy", "false");

  if (!list.length) {
    box.append(el("p", { class: "empty" }, "Belum ada alat di kategori ini."));
    return;
  }

  for (const item of list) {
    const soldOut = item.qty_available === 0;
    const photo =
      item.image_url && item.image_url.startsWith("https://")
        ? el("img", { src: item.image_url, alt: `Foto ${item.name}`, loading: "lazy" })
        : el("div", { class: "ph", "aria-hidden": "true" }, item.name.charAt(0));

    const borrowBtn = el("button", { type: "button", onclick: () => openDialog(item) }, "Pinjam");
    if (soldOut) borrowBtn.disabled = true;

    const cardActions = el("div", { class: "card-actions" }, borrowBtn);
    if (admin) {
      cardActions.append(
        el(
          "div",
          { class: "admin-row" },
          el("button", { type: "button", class: "ghost", onclick: () => openItemDialog(item) }, "Edit"),
          el("button", { type: "button", class: "danger", onclick: () => deleteItem(item) }, "Hapus")
        )
      );
    }

    box.append(
      el(
        "article",
        { class: "card" },
        photo,
        el("h3", {}, item.name),
        el("p", { class: "meta" }, `Kategori: ${item.category}`),
        el("p", { class: "meta" }, `Lokasi: ${item.location || "Lab"}`),
        el(
          "p",
          { class: soldOut ? "stock none" : "stock" },
          soldOut ? "Stok habis" : `Tersedia ${item.qty_available} dari ${item.qty_total}`
        ),
        cardActions
      )
    );
  }
}

function renderLoans(loans) {
  const body = $("#loans");
  const admin = isAdmin();
  body.replaceChildren();

  if (!loans.length) {
    body.append(
      el(
        "tr",
        {},
        el(
          "td",
          { colspan: admin ? "6" : "5", class: "empty" },
          "Belum ada peminjaman. Pilih alat di atas untuk mulai meminjam."
        )
      )
    );
    return;
  }

  const today = localDate();
  for (const loan of loans) {
    const late = loan.status === "borrowed" && loan.due_date < today;
    const label = loan.status === "returned" ? "Dikembalikan" : late ? "Terlambat" : "Dipinjam";
    const cls = loan.status === "returned" ? "returned" : late ? "late" : "borrowed";

    const actions = el("td", { class: "actions" });
    if (loan.status === "borrowed") {
      actions.append(el("button", { type: "button", onclick: () => returnLoan(loan) }, "Kembalikan"));
    }
    if (admin) {
    actions.append(
      el("button", { type: "button", class: "danger", onclick: () => deleteLoan(loan) }, "Hapus")
      );
    }
    if (!actions.childNodes.length) actions.textContent = "-";
    
    const cells = [el("td", {}, loan.items?.name || "-")];
    if (admin) cells.push(el("td", {}, loan.users?.name || "-"));
    cells.push(
      el("td", {}, loan.loan_date),
      el("td", {}, loan.due_date),
      el("td", {}, el("span", { class: `badge ${cls}` }, label)),
      actions
    );

    body.append(el("tr", {}, ...cells));
  }
}

// ---------- Aksi Peminjaman ----------
function openDialog(item) {
  state.picked = item;
  const due = new Date();
  due.setDate(due.getDate() + 7);
  $("#dlg-title").textContent = `Pinjam ${item.name}`;
  $("#due").min = localDate();
  $("#due").value = localDate(due);
  $("#notes").value = "";
  $("#due-err").textContent = "";
  $("#dlg").showModal();
}

async function returnLoan(loan) {
  try {
    await api(`/loans/${loan.loan_id}`, { method: "PUT" });
    toast(`${loan.items?.name || "Alat"} sudah dikembalikan.`);
    await refresh();
  } catch (err) {
    toast(err.message, "error");
  }
}

async function deleteLoan(loan) {
  const message =
    loan.status === "borrowed"
      ? "Hapus peminjaman ini? Alat akan dianggap tidak jadi dipinjam."
      : "Hapus riwayat peminjaman ini?";
  if (!confirm(message)) return;
  try {
    await api(`/loans/${loan.loan_id}`, { method: "DELETE" });
    toast("Peminjaman dihapus.");
    await refresh();
  } catch (err) {
    toast(err.message, "error");
  }
}

$("#loan-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const due = $("#due").value;
  const error = $("#due-err");
  error.textContent = "";

  if (!due) {
    error.textContent = "Pilih tanggal kembali.";
    return;
  }
  if (due < localDate()) {
    error.textContent = "Tanggal kembali tidak boleh sebelum hari ini.";
    return;
  }

  const submit = e.submitter;
  if (submit) submit.disabled = true;
  try {
    await api("/loans", {
      method: "POST",
      body: JSON.stringify({
        user_id: state.userId,
        item_id: state.picked.item_id,
        due_date: due,
        notes: $("#notes").value.trim() || null,
      }),
    });
    $("#dlg").close();
    toast(`${state.picked.name} berhasil dipinjam. Kembalikan sebelum ${due}.`);
    await refresh();
  } catch (err) {
    error.textContent = err.message;
    await loadItems().catch(() => {});
  } finally {
    if (submit) submit.disabled = false;
  }
});

// ---------- Aksi Admin (Inventaris Alat) ----------
function openItemDialog(item = null) {
  state.editingItem = item;
  $("#item-dlg-title").textContent = item ? `Edit ${item.name}` : "Tambah alat baru";
  $("#item-name").value = item ? item.name : "";
  $("#item-category").value = item ? item.category : "";
  $("#item-location").value = item ? item.location || "" : "";
  $("#item-qty").value = item ? item.qty_total : 1;
  $("#item-image").value = item ? item.image_url || "" : "";
  $("#item-err").textContent = "";
  $("#item-dlg").showModal();
}

async function deleteItem(item) {
  if (!confirm(`Hapus alat "${item.name}" dari inventaris?`)) return;
  try {
    await api(`/items/${item.item_id}`, { method: "DELETE" });
    toast(`${item.name} berhasil dihapus.`);
    await loadItems();
  } catch (err) {
    toast(err.message, "error");
  }
}

$("#item-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const error = $("#item-err");
  error.textContent = "";

  const payload = {
    name: $("#item-name").value.trim(),
    category: $("#item-category").value.trim(),
    location: $("#item-location").value.trim() || "Lab",
    qty_total: Number($("#item-qty").value),
    image_url: $("#item-image").value.trim() || null,
  };

  if (!payload.name || !payload.category) {
    error.textContent = "Nama dan kategori alat wajib diisi.";
    return;
  }

  const submit = e.submitter;
  if (submit) submit.disabled = true;
  try {
    if (state.editingItem) {
      await api(`/items/${state.editingItem.item_id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      toast(`${payload.name} berhasil diperbarui.`);
    } else {
      await api("/items", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      toast(`${payload.name} berhasil ditambahkan.`);
    }
    $("#item-dlg").close();
    await loadItems();
  } catch (err) {
    error.textContent = err.message;
  } finally {
    if (submit) submit.disabled = false;
  }
});

$("#btn-add-item").addEventListener("click", () => openItemDialog(null));
$("#item-cancel").addEventListener("click", () => $("#item-dlg").close());
$("#cancel").addEventListener("click", () => $("#dlg").close());
$("#category").addEventListener("change", renderItems);
$("#user").addEventListener("change", async (e) => {
  state.userId = Number(e.target.value);
  syncAdminUI();
  renderItems();
  try {
    await loadLoans();
  } catch (err) {
    toast(err.message, "error");
  }
});

// ---------- Mulai ----------
(async () => {
  try {
    await loadUsers();
    await refresh();
  } catch (err) {
    $("#alat").setAttribute("aria-busy", "false");
    toast(`Gagal memuat data: ${err.message}`, "error");
  }
})();

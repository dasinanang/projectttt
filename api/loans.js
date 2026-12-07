const { db } = require("./_db");

const isId = (v) => /^\d+$/.test(String(v));
const isDate = (v) =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v));

const DB_ERRORS = {
  USER_NOT_FOUND: [404, "Pengguna tidak ditemukan"],
  ITEM_NOT_FOUND: [404, "Alat tidak ditemukan"],
  LOAN_NOT_FOUND: [404, "Data peminjaman tidak ditemukan"],
  OUT_OF_STOCK: [409, "Stok alat habis"],
  ALREADY_RETURNED: [409, "Alat ini sudah dikembalikan"],
};

function fail(res, error) {
  const code = Object.keys(DB_ERRORS).find((c) =>
    (error.message || "").includes(c)
  );
  if (code) {
    return res.status(DB_ERRORS[code][0]).json({ error: DB_ERRORS[code][1] });
  }
  console.error(error);
  return res.status(500).json({ error: "Terjadi kesalahan pada server" });
}

// GET    /api/loans?user_id=1  -> riwayat peminjaman
// POST   /api/loans            -> ajukan pinjam (stok berkurang)
// PUT    /api/loans/:id        -> tandai dikembalikan (stok bertambah)
// DELETE /api/loans/:id        -> hapus peminjaman (stok dikembalikan jika masih dipinjam)
module.exports = async (req, res) => {
  const urlPath = (req.url || "").split("?")[0];
  const last = urlPath.split("/").filter(Boolean).pop();
  const rawId = req.query?.id || last;
  const id = isId(rawId) ? Number(rawId) : null;

  try {
    if (req.method === "GET") {
      const uid = req.query?.user_id;
      if (uid && !isId(uid)) {
        return res.status(400).json({ error: "user_id harus berupa angka" });
      }

      let query = db
        .from("loans")
        .select("*, items(name), users(name)")
        .order("loan_id", { ascending: false });
      if (uid) query = query.eq("user_id", uid);

      const { data, error } = await query;
      if (error) return fail(res, error);
      return res.status(200).json(data);
    }

    if (req.method === "POST") {
      let body = req.body;
      if (typeof body === "string") {
        try {
          body = JSON.parse(body || "{}");
        } catch {
          return res.status(400).json({ error: "Body harus berupa JSON yang valid" });
        }
      }
      body = body || {};
      const { user_id, item_id, due_date, notes } = body;

      if (!isId(user_id) || !isId(item_id)) {
        return res.status(400).json({ error: "user_id dan item_id wajib berupa angka" });
      }
      if (!isDate(due_date)) {
        return res.status(400).json({ error: "due_date wajib berformat YYYY-MM-DD" });
      }
      if (due_date < new Date().toISOString().slice(0, 10)) {
        return res.status(400).json({ error: "Tanggal kembali tidak boleh sebelum hari ini" });
      }
      if (notes && String(notes).length > 200) {
        return res.status(400).json({ error: "Keperluan maksimal 200 karakter" });
      }

      const { data, error } = await db.rpc("create_loan", {
        p_user_id: Number(user_id),
        p_item_id: Number(item_id),
        p_due_date: due_date,
        p_notes: notes || null,
      });
      if (error) return fail(res, error);
      return res.status(201).json(data);
    }

    if (req.method === "PUT") {
      if (!id) return res.status(400).json({ error: "ID peminjaman wajib ada di URL" });
      const { data, error } = await db.rpc("return_loan", { p_loan_id: id });
      if (error) return fail(res, error);
      return res.status(200).json(data);
    }

    if (req.method === "DELETE") {
      if (!id) return res.status(400).json({ error: "ID peminjaman wajib ada di URL" });
      const { error } = await db.rpc("delete_loan", { p_loan_id: id });
      if (error) return fail(res, error);
      return res.status(200).json({ message: "Peminjaman dihapus" });
    }

    return res.status(405).json({ error: "Method tidak diizinkan" });
  } catch (err) {
    return fail(res, err);
  }
};

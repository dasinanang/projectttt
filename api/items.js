const { db } = require("./_db");

const isId = (v) => /^\d+$/.test(String(v));

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body || "{}");
    } catch {
      return null;
    }
  }
  return req.body;
}

module.exports = async (req, res) => {
  const urlPath = (req.url || "").split("?")[0];
  const last = urlPath.split("/").filter(Boolean).pop();
  const rawId = req.query?.id || last;
  const id = isId(rawId) ? Number(rawId) : null;

  try {
    // GET /api/items
    if (req.method === "GET") {
      let query = db.from("items").select("*").order("name");
      const category = req.query?.category;
      if (category) query = query.eq("category", category);

      const { data, error } = await query;
      if (error) {
        console.error(error);
        return res.status(500).json({ error: "Gagal mengambil data alat" });
      }
      return res.status(200).json(data);
    }

    // POST /api/items (Tambah alat baru)
    if (req.method === "POST") {
      const body = parseBody(req);
      if (!body) return res.status(400).json({ error: "Body harus berupa JSON valid" });

      const name = String(body.name || "").trim();
      const category = String(body.category || "").trim();
      const location = String(body.location || "").trim() || "Lab";
      const qtyTotal = Number(body.qty_total);
      const imageUrl = String(body.image_url || "").trim() || null;

      if (!name || !category) {
        return res.status(400).json({ error: "Nama dan kategori alat wajib diisi" });
      }
      if (!Number.isInteger(qtyTotal) || qtyTotal < 1) {
        return res.status(400).json({ error: "Jumlah total minimal 1" });
      }
      if (imageUrl && !imageUrl.startsWith("https://")) {
        return res.status(400).json({ error: "URL gambar harus diawali https://" });
      }

      const { data, error } = await db
        .from("items")
        .insert({
          name,
          category,
          location,
          qty_total: qtyTotal,
          qty_available: qtyTotal,
          image_url: imageUrl,
        })
        .select()
        .single();

      if (error) {
        console.error(error);
        return res.status(500).json({ error: "Gagal menambah alat" });
      }
      return res.status(201).json(data);
    }

    // PUT /api/items/:id (Edit data & stok alat)
    if (req.method === "PUT") {
      if (!id) return res.status(400).json({ error: "ID alat wajib ada di URL" });
      const body = parseBody(req);
      if (!body) return res.status(400).json({ error: "Body harus berupa JSON valid" });

      const { data: existing, error: fetchErr } = await db
        .from("items")
        .select("qty_total, qty_available")
        .eq("item_id", id)
        .single();

      if (fetchErr || !existing) {
        return res.status(404).json({ error: "Alat tidak ditemukan" });
      }

      const name = String(body.name || "").trim();
      const category = String(body.category || "").trim();
      const location = String(body.location || "").trim() || "Lab";
      const qtyTotal = Number(body.qty_total);
      const imageUrl = String(body.image_url || "").trim() || null;

      if (!name || !category) {
        return res.status(400).json({ error: "Nama dan kategori alat wajib diisi" });
      }
      if (!Number.isInteger(qtyTotal) || qtyTotal < 0) {
        return res.status(400).json({ error: "Jumlah total tidak valid" });
      }
      if (imageUrl && !imageUrl.startsWith("https://")) {
        return res.status(400).json({ error: "URL gambar harus diawali https://" });
      }

      const borrowedCount = existing.qty_total - existing.qty_available;
      if (qtyTotal < borrowedCount) {
        return res.status(409).json({
          error: `Stok total tidak bisa kurang dari jumlah yang sedang dipinjam (${borrowedCount})`,
        });
      }

      const { data, error } = await db
        .from("items")
        .update({
          name,
          category,
          location,
          qty_total: qtyTotal,
          qty_available: qtyTotal - borrowedCount,
          image_url: imageUrl,
        })
        .eq("item_id", id)
        .select()
        .single();

      if (error) {
        console.error(error);
        return res.status(500).json({ error: "Gagal memperbarui alat" });
      }
      return res.status(200).json(data);
    }

    // DELETE /api/items/:id (Hapus alat)
    if (req.method === "DELETE") {
      if (!id) return res.status(400).json({ error: "ID alat wajib ada di URL" });

      const { error } = await db.from("items").delete().eq("item_id", id);
      if (error) {
        if (error.code === "23503") {
          return res.status(409).json({
            error: "Alat tidak bisa dihapus karena masih memiliki riwayat peminjaman",
          });
        }
        console.error(error);
        return res.status(500).json({ error: "Gagal menghapus alat" });
      }
      return res.status(200).json({ message: "Alat dihapus" });
    }

    return res.status(405).json({ error: "Method tidak diizinkan" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Terjadi kesalahan pada server" });
  }
};

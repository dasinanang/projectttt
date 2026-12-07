const { db } = require("./_db");

// GET /api/items            -> semua alat
// GET /api/items?category=X -> filter per kategori
module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method tidak diizinkan" });
  }

  let query = db.from("items").select("*").order("name");
  const category = req.query?.category;
  if (category) query = query.eq("category", category);

  const { data, error } = await query;
  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Gagal mengambil data alat" });
  }

  return res.status(200).json(data);
};

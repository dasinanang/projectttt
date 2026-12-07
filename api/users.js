const { db } = require("./_db");

// GET /api/users -> daftar pengguna (tanpa email) untuk pemilih pengguna sementara.
module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method tidak diizinkan" });
  }

  const { data, error } = await db
    .from("users")
    .select("user_id, name, role")
    .order("user_id");

  if (error) {
    console.error(error);
    return res.status(500).json({ error: "Gagal mengambil data pengguna" });
  }

  return res.status(200).json(data);
};

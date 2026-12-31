
const express = require("express");
const multer = require("multer");
const QRCode = require("qrcode");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const BUCKET = "customer-pdfs";
const DATA = path.join(__dirname, "data");

fs.mkdirSync(DATA, { recursive: true });
const DB = path.join(DATA, "orders.json");
if (!fs.existsSync(DB)) fs.writeFileSync(DB, "[]");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const readOrders = () => JSON.parse(fs.readFileSync(DB, "utf8"));
const saveOrders = rows => fs.writeFileSync(DB, JSON.stringify(rows, null, 2));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const ok = file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf");
    cb(ok ? null : new Error("Only PDF files are allowed"), ok);
  }
});

function admin(req, res, next) {
  if (!ADMIN_PIN || req.headers["x-admin-pin"] !== ADMIN_PIN) {
    return res.status(401).json({ error: "गलत Admin PIN" });
  }
  next();
}

function supabaseHeaders(extra = {}) {
  return {
    apikey: SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
    ...extra
  };
}

function encodeStoragePath(filePath) {
  return filePath.split("/").map(encodeURIComponent).join("/");
}

async function uploadPdfToSupabase(file, storagePath) {
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new Error("Supabase Environment Variables missing");
  }

  const url = `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${encodeStoragePath(storagePath)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: supabaseHeaders({
      "Content-Type": "application/pdf",
      "x-upsert": "false"
    }),
    body: file.buffer
  });

  if (!response.ok) {
    throw new Error(`Supabase PDF upload failed (${response.status}): ${await response.text()}`);
  }
}

async function createSignedPdfUrl(storagePath) {
  const url = `${SUPABASE_URL}/storage/v1/object/sign/${BUCKET}/${encodeStoragePath(storagePath)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: supabaseHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ expiresIn: 3600 })
  });

  if (!response.ok) {
    throw new Error(`Could not create PDF link (${response.status}): ${await response.text()}`);
  }

  const result = await response.json();
  const signedPath = result.signedURL || result.signedUrl;

  if (!signedPath) throw new Error("Supabase did not return a signed PDF link");

  return signedPath.startsWith("http")
    ? signedPath
    : `${SUPABASE_URL}/storage/v1${signedPath.startsWith("/") ? "" : "/"}${signedPath}`;
}

app.post("/api/orders", upload.single("pdf"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "PDF चुनें" });

    const { customer, phone, color, sides, copies, payment } = req.body;

    if (!customer || !phone || !/^[0-9+\-\s]{8,15}$/.test(phone)) {
      return res.status(400).json({ error: "नाम और सही मोबाइल नंबर भरें" });
    }

    if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
      return res.status(503).json({ error: "PDF storage अभी configure नहीं है। दुकान से संपर्क करें।" });
    }

    const id = crypto.randomBytes(4).toString("hex").toUpperCase();
    const safeOriginalName = path.basename(req.file.originalname).replace(/[\\/]/g, "_");
    const storagePath = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}.pdf`;

    await uploadPdfToSupabase(req.file, storagePath);

    const order = {
      id,
      customer: customer.trim(),
      phone: phone.trim(),
      file: storagePath,
      originalFile: safeOriginalName,
      color: color || "bw",
      sides: sides || "single",
      copies: Math.max(1, Math.min(100, Number(copies) || 1)),
      payment: payment || "shop",
      status: "Pending",
      createdAt: new Date().toISOString()
    };

    const rows = readOrders();
    rows.unshift(order);
    saveOrders(rows);

    res.json({ ok: true, id: order.id });
  } catch (error) {
    console.error("Order upload error:", error.message);
    res.status(500).json({ error: "PDF upload नहीं हो पाया। कृपया दोबारा कोशिश करें।" });
  }
});

app.get("/api/orders", admin, async (_, res) => {
  try {
    const rows = readOrders();
    const orders = await Promise.all(rows.map(async order => ({
      ...order,
      fileUrl: order.file ? await createSignedPdfUrl(order.file) : null
    })));

    res.json(orders);
  } catch (error) {
    console.error("Orders read error:", error.message);
    res.status(500).json({ error: "ऑर्डर या PDF लिंक लोड नहीं हो पाए।" });
  }
});

app.patch("/api/orders/:id", admin, (req, res) => {
  const allowed = ["Pending", "Printing", "Completed"];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: "Invalid status" });

  const rows = readOrders();
  const order = rows.find(x => x.id === req.params.id);

  if (!order) return res.status(404).json({ error: "Order not found" });

  order.status = req.body.status;
  saveOrders(rows);
  res.json({ ok: true });
});

app.get("/api/qr", async (_, res) => {
  const url = `${BASE_URL}/`;
  res.type("png").send(await QRCode.toBuffer(url, { width: 600, margin: 2 }));
});

app.use((err, req, res, next) => {
  console.error("Request error:", err.message);
  res.status(400).json({ error: err.message || "Upload failed" });
});

app.listen(PORT, () => console.log(`Print Cafe Portal running on port ${PORT}`));

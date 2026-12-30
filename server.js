const express = require("express");
const multer = require("multer");
const QRCode = require("qrcode");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || "1234"; // Change before public launch!
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const DATA = path.join(__dirname, "data");
const UPLOADS = path.join(__dirname, "uploads");
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });
const DB = path.join(DATA, "orders.json");
if (!fs.existsSync(DB)) fs.writeFileSync(DB, "[]");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/files", express.static(UPLOADS));

const readOrders = () => JSON.parse(fs.readFileSync(DB, "utf8"));
const saveOrders = rows => fs.writeFileSync(DB, JSON.stringify(rows, null, 2));
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOADS),
  filename: (_, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(5).toString("hex")}.pdf`)
});
const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const ok = file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf");
    cb(ok ? null : new Error("Only PDF files are allowed"), ok);
  }
});

function admin(req, res, next) {
  if (req.headers["x-admin-pin"] !== ADMIN_PIN) return res.status(401).json({ error: "गलत Admin PIN" });
  next();
}

app.post("/api/orders", upload.single("pdf"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "PDF चुनें" });
  const { customer, phone, color, sides, copies, payment } = req.body;
  if (!customer || !phone || !/^[0-9+\-\s]{8,15}$/.test(phone)) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: "नाम और सही मोबाइल नंबर भरें" });
  }
  const order = {
    id: crypto.randomBytes(4).toString("hex").toUpperCase(),
    customer: customer.trim(), phone: phone.trim(),
    file: req.file.filename, originalFile: req.file.originalname,
    color: color || "bw", sides: sides || "single",
    copies: Math.max(1, Math.min(100, Number(copies) || 1)),
    payment: payment || "shop", status: "Pending",
    createdAt: new Date().toISOString()
  };
  const rows = readOrders(); rows.unshift(order); saveOrders(rows);
  res.json({ ok: true, id: order.id });
});

app.get("/api/orders", admin, (_, res) => res.json(readOrders()));
app.patch("/api/orders/:id", admin, (req, res) => {
  const allowed = ["Pending", "Printing", "Completed"];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: "Invalid status" });
  const rows = readOrders();
  const order = rows.find(x => x.id === req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  order.status = req.body.status; saveOrders(rows); res.json({ ok: true });
});
app.get("/api/qr", async (_, res) => {
  const url = `${BASE_URL}/`;
  res.type("png").send(await QRCode.toBuffer(url, { width: 600, margin: 2 }));
});

app.use((err, req, res, next) => res.status(400).json({ error: err.message || "Upload failed" }));
app.listen(PORT, () => console.log(`Print Cafe Portal running on ${BASE_URL}`));

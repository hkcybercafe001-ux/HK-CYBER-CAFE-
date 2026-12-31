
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
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const BUCKET = "customer-pdfs";

const DATA = path.join(__dirname, "data");
const DB = path.join(DATA, "orders.json");

fs.mkdirSync(DATA, { recursive: true });
if (!fs.existsSync(DB)) fs.writeFileSync(DB, "[]");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function apiHeaders(extra = {}) {
  return {
    apikey: SUPABASE_SECRET_KEY,
    ...extra
  };
}

function encodeStoragePath(filePath) {
  return filePath.split("/").map(encodeURIComponent).join("/");
}

async function supabaseRequest(endpoint, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new Error("Supabase environment variables missing");
  }

  const response = await fetch(`${SUPABASE_URL}${endpoint}`, {
    ...options,
    headers: apiHeaders(options.headers || {})
  });

  if (!response.ok) {
    throw new Error(
      `Supabase error (${response.status}): ${await response.text()}`
    );
  }

  return response;
}

async function uploadPdfToSupabase(file, storagePath) {
  const endpoint =
    `/storage/v1/object/${BUCKET}/${encodeStoragePath(storagePath)}`;

  await supabaseRequest(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/pdf",
      "x-upsert": "false"
    },
    body: file.buffer
  });
}

async function createSignedPdfUrl(storagePath) {
  const endpoint =
    `/storage/v1/object/sign/${BUCKET}/${encodeStoragePath(storagePath)}`;

  const response = await supabaseRequest(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 3600 })
  });

  const result = await response.json();
  const signedPath = result.signedURL || result.signedUrl;

  if (!signedPath) throw new Error("Signed PDF link missing");

  return signedPath.startsWith("http")
    ? signedPath
    : `${SUPABASE_URL}/storage/v1${signedPath.startsWith("/") ? "" : "/"}${signedPath}`;
}

function toDatabase(order) {
  return {
    id: order.id,
    customer: order.customer,
    phone: order.phone,
    file: order.file,
    original_file: order.originalFile,
    color: order.color,
    sides: order.sides,
    copies: order.copies,
    payment: order.payment,
    status: order.status,
    created_at: order.createdAt
  };
}

function fromDatabase(order) {
  return {
    id: order.id,
    customer: order.customer,
    phone: order.phone,
    file: order.file,
    originalFile: order.original_file,
    color: order.color,
    sides: order.sides,
    copies: order.copies,
    payment: order.payment,
    status: order.status,
    createdAt: order.created_at
  };
}

async function saveOrder(order) {
  await supabaseRequest("/rest/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    },
    body: JSON.stringify(toDatabase(order))
  });
}

async function getOrders() {
  const response = await supabaseRequest(
    "/rest/v1/orders?select=*&order=created_at.desc"
  );

  return response.json();
}

// ग्राहक का ऑर्डर ट्रैक करना
app.post("/api/orders/track", async (req, res) => {
  try {
    const { id, phone } = req.body;

    if (!id || !phone) {
      return res.status(400).json({
        error: "Order ID और मोबाइल नंबर भरें"
      });
    }

    const cleanId = String(id).trim().toUpperCase();
    const cleanPhone = String(phone).replace(/\D/g, "");

    if (
      !/^[A-F0-9]{8}$/.test(cleanId) ||
      cleanPhone.length < 10 ||
      cleanPhone.length > 15
    ) {
      return res.status(400).json({
        error: "Order ID या मोबाइल नंबर सही नहीं है"
      });
    }

    const response = await supabaseRequest(
      `/rest/v1/orders?id=eq.${encodeURIComponent(cleanId)}&select=id,customer,phone,color,sides,copies,payment,status,created_at`
    );

    const rows = await response.json();
    const order = rows[0];

    if (
      !order ||
      String(order.phone).replace(/\D/g, "") !== cleanPhone
    ) {
      return res.status(404).json({
        error: "ऑर्डर नहीं मिला। जानकारी जाँचें।"
      });
    }

    res.json({
      ok: true,
      order: {
        id: order.id,
        customer: order.customer,
        color: order.color,
        sides: order.sides,
        copies: order.copies,
        payment: order.payment,
        status: order.status,
        createdAt: order.created_at
      }
    });

  } catch (error) {
    console.error("Order tracking error:", error.message);
    res.status(500).json({
      error: "ऑर्डर ट्रैक नहीं हो पाया। दोबारा कोशिश करें।"
    });
  }
});

async function updateOrderStatus(id, status) {
  const endpoint =
    `/rest/v1/orders?id=eq.${encodeURIComponent(id)}&select=id`;

  const response = await supabaseRequest(endpoint, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify({ status })
  });

  const updated = await response.json();
  return updated.length > 0;
}

// पुराने Render orders.json को Database में एक बार सुरक्षित migrate करें।
async function migrateOldOrders() {
  const migratedFile = `${DB}.migrated`;

  if (fs.existsSync(migratedFile)) return;

  const oldOrders = JSON.parse(fs.readFileSync(DB, "utf8"));

  if (oldOrders.length) {
    const records = oldOrders.map(toDatabase);

    await supabaseRequest(
      "/rest/v1/orders?on_conflict=id",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Prefer: "resolution=ignore-duplicates,return=minimal"
        },
        body: JSON.stringify(records)
      }
    );
  }

  fs.renameSync(DB, migratedFile);
  console.log("Old orders migration completed");
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const ok =
      file.mimetype === "application/pdf" ||
      file.originalname.toLowerCase().endsWith(".pdf");

    cb(ok ? null : new Error("Only PDF files are allowed"), ok);
  }
});

function admin(req, res, next) {
  if (!ADMIN_PIN || req.headers["x-admin-pin"] !== ADMIN_PIN) {
    return res.status(401).json({ error: "गलत Admin PIN" });
  }
  next();
}

// नया PDF ऑर्डर
app.post("/api/orders", upload.single("pdf"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "PDF चुनें" });
    }

    const { customer, phone, color, sides, copies, payment } = req.body;

    if (!customer || !phone || !/^[0-9+\-\s]{8,15}$/.test(phone)) {
      return res.status(400).json({
        error: "नाम और सही मोबाइल नंबर भरें"
      });
    }

    const id = crypto.randomBytes(4).toString("hex").toUpperCase();
    const storagePath =
      `${Date.now()}-${crypto.randomBytes(8).toString("hex")}.pdf`;

    await uploadPdfToSupabase(req.file, storagePath);

    const order = {
      id,
      customer: customer.trim(),
      phone: phone.trim(),
      file: storagePath,
      originalFile: path.basename(req.file.originalname),
      color: color || "bw",
      sides: sides || "single",
      copies: Math.max(1, Math.min(100, Number(copies) || 1)),
      payment: payment || "shop",
      status: "Pending",
      createdAt: new Date().toISOString()
    };

    await saveOrder(order);

    res.json({ ok: true, id });
  } catch (error) {
    console.error("Order upload error:", error.message);
    res.status(500).json({
      error: "PDF upload नहीं हो पाया। कृपया दोबारा कोशिश करें।"
    });
  }
});

// Admin के सभी ऑर्डर
app.get("/api/orders", admin, async (_, res) => {
  try {
    const rows = await getOrders();

    const orders = await Promise.all(
      rows.map(async row => {
        const order = fromDatabase(row);

        return {
          ...order,
          fileUrl: order.file
            ? await createSignedPdfUrl(order.file)
            : null
        };
      })
    );

    res.json(orders);
  } catch (error) {
    console.error("Orders read error:", error.message);
    res.status(500).json({
      error: "ऑर्डर या PDF लिंक लोड नहीं हो पाए।"
    });
  }
});

// Admin ऑर्डर का स्टेटस बदले
app.patch("/api/orders/:id", admin, async (req, res) => {
  try {
    const allowed = ["Pending", "Printing", "Completed"];

    if (!allowed.includes(req.body.status)) {
      return res.status(400).json({ error: "Invalid status" });
    }

    const updated = await updateOrderStatus(
      req.params.id,
      req.body.status
    );

    if (!updated) {
      return res.status(404).json({ error: "Order not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error("Status update error:", error.message);
    res.status(500).json({ error: "Status update नहीं हुआ" });
  }
});

// QR Code
app.get("/api/qr", async (_, res) => {
  const url = `${BASE_URL}/`;
  res.type("png").send(
    await QRCode.toBuffer(url, { width: 600, margin: 2 })
  );
});

// Error handling
app.use((err, req, res, next) => {
  console.error("Request error:", err.message);
  res.status(400).json({
    error: err.message || "Upload failed"
  });
});

// Server Start
async function start() {
  try {
    await migrateOldOrders();
    app.listen(PORT, () => {
      console.log(`Print Cafe Portal running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Database startup error:", error.message);
    process.exit(1);
  }
}

start();

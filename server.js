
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

// Google Search Console के लिए robots.txt का स्पष्ट route
app.get("/robots.txt", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.type("text/plain");
  res.sendFile(path.join(__dirname, "public", "robots.txt"));
});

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

async function uploadFileToSupabase(file, storagePath) {
  const endpoint =
    `/storage/v1/object/${BUCKET}/${encodeStoragePath(storagePath)}`;

  await supabaseRequest(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": file.mimetype,
      "x-upsert": "false"
    },
    body: file.buffer
  });
}

async function deleteFileFromSupabase(storagePath) {
  if (!storagePath) return;

  const endpoint =
    `/storage/v1/object/${BUCKET}/${encodeStoragePath(storagePath)}`;

  await supabaseRequest(endpoint, {
    method: "DELETE"
  });
}

async function createSignedFileUrl(storagePath) {
  const endpoint =
    `/storage/v1/object/sign/${BUCKET}/${encodeStoragePath(storagePath)}`;

  const response = await supabaseRequest(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 3600 })
  });

  const result = await response.json();
  const signedPath = result.signedURL || result.signedUrl;

  if (!signedPath) throw new Error("Signed file link missing");

  return signedPath.startsWith("http")
    ? signedPath
    : `${SUPABASE_URL}/storage/v1${signedPath.startsWith("/") ? "" : "/"}${signedPath}`;
}

function calculatePrice(pages, color, sides, copies) {
  let rate = 0;
  let quantity = 0;

  if (sides === "double") {
    quantity = Math.ceil(pages / 2) * copies;
    rate = color === "color" ? 30 : 15;
  } else {
    quantity = pages * copies;
    rate = color === "color" ? 20 : 10;
  }

  return {
    rate,
    quantity,
    totalPrice: rate * quantity
  };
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
    pages: order.pages || 0,
    total_price: order.totalPrice || 0,
    payment: order.payment,
    status: order.status,
    created_at: order.createdAt
  };
}

function fromDatabase(order) {
  const originalFile = order.original_file || "";
  const extension = path.extname(originalFile).toLowerCase();

  return {
    id: order.id,
    customer: order.customer,
    phone: order.phone,
    file: order.file,
    originalFile,
    fileType: extension === ".pdf" ? "pdf" : "image",
    color: order.color,
    sides: order.sides,
    copies: order.copies,
    pages: order.pages || 0,
    totalPrice: Number(order.total_price || 0),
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

// मोबाइल नंबर से ऑर्डर ट्रैक करना
app.post("/api/orders/track", async (req, res) => {
  try {
    const cleanPhone = String(req.body.phone || "").replace(/\D/g, "");

    if (cleanPhone.length < 10 || cleanPhone.length > 15) {
      return res.status(400).json({
        error: "सही मोबाइल नंबर डालें"
      });
    }

    const response = await supabaseRequest(
      "/rest/v1/orders?select=id,customer,phone,color,sides,copies,pages,total_price,payment,status,created_at&order=created_at.desc"
    );

    const allRows = await response.json();

    const rows = allRows.filter(order =>
      String(order.phone || "").replace(/\D/g, "") === cleanPhone
    );

    if (!rows.length) {
      return res.status(404).json({
        error: "इस मोबाइल नंबर से कोई ऑर्डर नहीं मिला।"
      });
    }

    const order = rows[0];

    res.json({
      ok: true,
      order: {
        id: order.id,
        customer: order.customer,
        color: order.color,
        sides: order.sides,
        copies: order.copies,
        pages: order.pages || 0,
        totalPrice: Number(order.total_price || 0),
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

// पुराने orders.json को Database में migrate करना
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

// PDF, JPG, JPEG और PNG Upload
const allowedTypes = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png"
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const expectedExtension = allowedTypes[file.mimetype];

    const valid =
      expectedExtension &&
      (
        extension === expectedExtension ||
        (file.mimetype === "image/jpeg" && extension === ".jpeg")
      );

    cb(
      valid ? null : new Error("Only PDF, JPG, JPEG and PNG files are allowed"),
      Boolean(valid)
    );
  }
});

function admin(req, res, next) {
  if (!ADMIN_PIN || req.headers["x-admin-pin"] !== ADMIN_PIN) {
    return res.status(401).json({ error: "गलत Admin PIN" });
  }
  next();
}

// नया PDF या Photo ऑर्डर
app.post("/api/orders", upload.single("pdf"), async (req, res) => {
  let uploadedPath = null;

  try {
    if (!req.file) {
      return res.status(400).json({
        error: "PDF या फोटो चुनें"
      });
    }

    const { customer, phone, color, sides, copies, payment, pages } = req.body;

    if (!customer || !phone || !/^[0-9+\-\s]{8,15}$/.test(phone)) {
      return res.status(400).json({
        error: "नाम और सही मोबाइल नंबर भरें"
      });
    }

    const selectedColor = color === "color" ? "color" : "bw";
    const selectedSides = sides === "double" ? "double" : "single";
    const selectedCopies = Math.max(1, Math.min(100, Number(copies) || 1));

    const isPdf = req.file.mimetype === "application/pdf";

    // PDF में उसके वास्तविक पेज, फोटो में 1 पेज
    const pageCount = isPdf ? Number(pages) : 1;

    if (
      !Number.isInteger(pageCount) ||
      pageCount < 1 ||
      pageCount > 10000
    ) {
      return res.status(400).json({
        error: "PDF के पेज की सही संख्या नहीं मिली। PDF दोबारा चुनें।"
      });
    }

    const price = calculatePrice(
      pageCount,
      selectedColor,
      selectedSides,
      selectedCopies
    );

    const id = crypto.randomBytes(4).toString("hex").toUpperCase();

    const extension = allowedTypes[req.file.mimetype];

    const storagePath =
      `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${extension}`;

    await uploadFileToSupabase(req.file, storagePath);
    uploadedPath = storagePath;

    const order = {
      id,
      customer: customer.trim(),
      phone: phone.trim(),
      file: storagePath,
      originalFile: path.basename(req.file.originalname),
      color: selectedColor,
      sides: selectedSides,
      copies: selectedCopies,
      pages: pageCount,
      totalPrice: price.totalPrice,
      payment: payment === "online" ? "online" : "shop",
      status: "Pending",
      createdAt: new Date().toISOString()
    };

    await saveOrder(order);
    uploadedPath = null;

    res.json({
      ok: true,
      id,
      pages: pageCount,
      totalPrice: price.totalPrice,
      fileType: isPdf ? "pdf" : "image"
    });

  } catch (error) {
    if (uploadedPath) {
      try {
        await deleteFileFromSupabase(uploadedPath);
      } catch (cleanupError) {
        console.error("File cleanup error:", cleanupError.message);
      }
    }

    console.error("Order upload error:", error.message);
    res.status(500).json({
      error: "फाइल अपलोड नहीं हो पाई। कृपया दोबारा कोशिश करें।"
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
            ? await createSignedFileUrl(order.file)
            : null
        };
      })
    );

    res.json(orders);

  } catch (error) {
    console.error("Orders read error:", error.message);
    res.status(500).json({
      error: "ऑर्डर या फाइल लिंक लोड नहीं हो पाए।"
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

// Admin ऑर्डर और उसकी PDF/Photo Delete करे
app.delete("/api/orders/:id", admin, async (req, res) => {
  try {
    const id = req.params.id;

    const findResponse = await supabaseRequest(
      `/rest/v1/orders?id=eq.${encodeURIComponent(id)}&select=id,file`
    );

    const rows = await findResponse.json();

    if (!rows.length) {
      return res.status(404).json({
        error: "यह ऑर्डर नहीं मिला।"
      });
    }

    const storagePath = rows[0].file;

    if (storagePath) {
      await deleteFileFromSupabase(storagePath);
    }

    await supabaseRequest(
      `/rest/v1/orders?id=eq.${encodeURIComponent(id)}`,
      {
        method: "DELETE",
        headers: {
          Prefer: "return=minimal"
        }
      }
    );

    res.json({
      ok: true,
      message: "ऑर्डर और फाइल दोनों Delete हो गए।"
    });

  } catch (error) {
    console.error("Delete order error:", error.message);

    res.status(500).json({
      error: "ऑर्डर Delete नहीं हुआ। दोबारा कोशिश करें।"
    });
  }
});

// QR Code
app.get("/api/qr", async (_, res) => {
  try {
    const url = `${BASE_URL}/`;

    res.type("png").send(
      await QRCode.toBuffer(url, { width: 600, margin: 2 })
    );

  } catch (error) {
    console.error("QR error:", error.message);
    res.status(500).json({ error: "QR code नहीं बन पाया" });
  }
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

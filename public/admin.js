
let pin = "";
let ordersCache = [];

const $ = s => document.querySelector(s);

$("#loginBtn").onclick = async () => {
  pin = $("#pin").value.trim();

  if (!pin) {
    $("#err").textContent = "Admin PIN डालें।";
    return;
  }

  await load();
};

$("#refresh").onclick = load;

// LOAD ORDERS
async function load() {
  $("#err").textContent = "";

  try {
    const r = await fetch("/api/orders", {
      headers: { "x-admin-pin": pin }
    });

    const data = await r.json();

    if (!r.ok) throw new Error(data.error || "Orders लोड नहीं हुए");

    ordersCache = data;

    $("#login").hidden = true;
    $("#dashboard").hidden = false;

    $("#stats").innerHTML =
      `<div><b>${data.length}</b><small>Total Orders</small></div>` +
      `<div><b>${data.filter(x => x.status === "Pending").length}</b><small>Pending</small></div>` +
      `<div><b>${data.filter(x => x.status === "Printing").length}</b><small>Printing</small></div>` +
      `<div><b>${data.filter(x => x.status === "Completed").length}</b><small>Completed</small></div>`;

    $("#orders").innerHTML = data.length
      ? data.map(o => {
          const image = isImage(o);

          return `
            <article class="order">

              <div class="orderhead">
                <strong>${esc(o.customer)}</strong>
                <span class="tag">${esc(o.status)}</span>
              </div>

              <p>${esc(o.phone)} · Order #${esc(o.id)}</p>

              <p>
                ${o.color === "color" ? "Colour" : "B&W"}
                ·
                ${o.sides === "double" ? "Both Side" : "Single Side"}
                ·
                ${Number(o.copies) || 1} Copy/Copies
              </p>

              <p>
                ${image ? "Photo" : "PDF"} Pages:
                ${Number(o.pages) || (image ? 1 : 0)}
              </p>

              <p>
                <strong>
                  Total Price: ₹${Number(o.totalPrice || 0).toFixed(2)}
                </strong>
              </p>

              <p>
                Payment:
                ${o.payment === "online" ? "Online (verify)" : "At shop"}
              </p>

              ${
                o.fileUrl
                  ? image
                    ? `
                      <p><strong>Customer Photo:</strong></p>
                      <img
                        src="${esc(o.fileUrl)}"
                        alt="Customer Photo"
                        style="max-width:220px;max-height:220px;object-fit:contain;border:1px solid #ddd;border-radius:8px;"
                      >
                      <p>
                        <a href="${esc(o.fileUrl)}" target="_blank" rel="noopener">
                          Photo खोलें
                        </a>
                      </p>
                      <button
                        class="secondary"
                        data-action="print"
                        data-id="${esc(o.id)}">
                        Photo Print करें
                      </button>
                    `
                    : `
                      <a href="${esc(o.fileUrl)}" target="_blank" rel="noopener">
                        ${esc(o.originalFile || "Open PDF")}
                      </a>
                    `
                  : `<p>File link उपलब्ध नहीं है</p>`
              }

              <div class="actions">

                <button class="secondary"
                  data-action="status"
                  data-id="${esc(o.id)}"
                  data-status="Printing">
                  Printing
                </button>

                <button
                  data-action="status"
                  data-id="${esc(o.id)}"
                  data-status="Completed">
                  Completed
                </button>

                <button class="light"
                  data-action="status"
                  data-id="${esc(o.id)}"
                  data-status="Pending">
                  Pending
                </button>

                <button class="secondary"
                  data-action="whatsapp"
                  data-id="${esc(o.id)}">
                  WhatsApp
                </button>

                <button class="delete-btn"
                  data-action="delete"
                  data-id="${esc(o.id)}">
                  Delete
                </button>

              </div>

            </article>
          `;
        }).join("")
      : "<p class='muted'>अभी कोई ऑर्डर नहीं आया है।</p>";

  } catch (e) {
    $("#err").textContent = e.message;
  }
}

// CHECK IMAGE OR PDF
function isImage(o) {
  const type = String(o.fileType || o.mimeType || "").toLowerCase();
  const filename = String(o.originalFile || o.file || "").toLowerCase();

  return type.startsWith("image/") ||
    /\.(jpg|jpeg|png)(\?|$)/i.test(filename);
}

// BUTTON CLICK HANDLING
$("#orders").addEventListener("click", e => {
  const button = e.target.closest("button[data-action]");
  if (!button) return;

  const id = button.dataset.id;
  const action = button.dataset.action;

  if (action === "status") {
    updateOrderStatus(id, button.dataset.status);
  }

  if (action === "whatsapp") {
    sendWhatsApp(id);
  }

  if (action === "delete") {
    deleteOrder(id);
  }

  if (action === "print") {
    printPhoto(id);
  }
});

// PRINT PHOTO
window.printPhoto = (id) => {
  const order = ordersCache.find(
    o => String(o.id) === String(id)
  );

  if (!order || !order.fileUrl) {
    alert("Photo नहीं मिली। Refresh करें।");
    return;
  }

  if (!isImage(order)) {
    alert("यह PDF फाइल है। इसे Open PDF से खोलें।");
    return;
  }

  const printWindow = window.open("", "_blank");

  if (!printWindow) {
    alert("Print window खुल नहीं पाया। Browser में pop-ups allow करें।");
    return;
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Photo Print</title>
      <style>
        @page { margin: 10mm; }
        body {
          margin: 0;
          padding: 10px;
          text-align: center;
        }
        img {
          max-width: 100%;
          max-height: 95vh;
          object-fit: contain;
        }
      </style>
    </head>
    <body>
      <img id="photo" src="${esc(order.fileUrl)}">
      <script>
        const photo = document.getElementById("photo");

        photo.onload = () => {
          window.focus();
          window.print();
        };

        photo.onerror = () => {
          document.body.innerHTML = "Photo लोड नहीं हो पाई।";
        };
      <\/script>
    </body>
    </html>
  `);

  printWindow.document.close();
};

// ORDER STATUS UPDATE
window.updateOrderStatus = async (id, newStatus) => {
  try {
    const r = await fetch(
      `/api/orders/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-admin-pin": pin
        },
        body: JSON.stringify({ status: newStatus })
      }
    );

    if (!r.ok) {
      const data = await r.json();
      throw new Error(data.error || "Status update नहीं हुआ");
    }

    await load();

  } catch (e) {
    alert(e.message);
  }
};

// DELETE ORDER + FILE
window.deleteOrder = async (id) => {
  const order = ordersCache.find(
    o => String(o.id) === String(id)
  );

  if (!order) {
    alert("Order नहीं मिला। Refresh करें।");
    return;
  }

  const confirmDelete = confirm(
    `क्या आप यह ऑर्डर हमेशा के लिए Delete करना चाहते हैं?\n\n` +
    `Customer: ${order.customer}\n` +
    `Order ID: ${order.id}\n\n` +
    `इसकी PDF/Photo फाइल भी Delete हो जाएगी।\n` +
    `यह वापस नहीं आएगा।`
  );

  if (!confirmDelete) return;

  try {
    const r = await fetch(
      `/api/orders/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
        headers: { "x-admin-pin": pin }
      }
    );

    const data = await r.json();

    if (!r.ok) {
      throw new Error(data.error || "Delete नहीं हुआ");
    }

    alert("ऑर्डर और उसकी फाइल Delete हो गई।");
    await load();

  } catch (e) {
    alert(e.message);
  }
};

// WHATSAPP MESSAGE
window.sendWhatsApp = (id) => {
  const order = ordersCache.find(
    o => String(o.id) === String(id)
  );

  if (!order) {
    alert("Order नहीं मिला। Refresh करें।");
    return;
  }

  let phone = String(order.phone || "").replace(/\D/g, "");

  if (phone.startsWith("0")) {
    phone = phone.slice(1);
  }

  if (phone.length === 10) {
    phone = "91" + phone;
  }

  if (phone.length !== 12 || !phone.startsWith("91")) {
    alert("ग्राहक का सही 10 अंकों का भारतीय मोबाइल नंबर उपलब्ध नहीं है।");
    return;
  }

  const message =
    `नमस्ते ${order.customer},\n\n` +
    `HK CYBER CAFE में आपका ऑर्डर प्राप्त हुआ है।\n\n` +
    `Order ID: ${order.id}\n` +
    `Status: ${order.status}\n` +
    `Print: ${order.color === "color" ? "Colour" : "B&W"}\n` +
    `Sides: ${order.sides === "double" ? "Both Side" : "Single Side"}\n` +
    `Copies: ${order.copies}\n` +
    `Pages: ${order.pages || 0}\n` +
    `Total Price: ₹${Number(order.totalPrice || 0).toFixed(2)}\n\n` +
    `धन्यवाद!\nHK CYBER CAFE`;

  const url =
    "https://wa.me/" +
    phone +
    "?text=" +
    encodeURIComponent(message);

  window.open(url, "_blank");
};

// HTML SECURITY
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

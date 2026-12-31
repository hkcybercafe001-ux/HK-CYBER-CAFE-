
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

async function load() {
  $("#err").textContent = "";

  try {
    const r = await fetch("/api/orders", {
      headers: {
        "x-admin-pin": pin
      }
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
      ? data.map(o => `
        <article class="order">

          <div class="orderhead">
            <strong>${esc(o.customer)}</strong>
            <span class="tag">${esc(o.status)}</span>
          </div>

          <p>
            ${esc(o.phone)} · Order #${esc(o.id)}
          </p>

          <p>
            ${o.color === "color" ? "Colour" : "B&W"}
            ·
            ${o.sides === "double" ? "Both Side" : "Single Side"}
            ·
            ${Number(o.copies) || 1} Copy/Copies
          </p>

          <p>
            PDF Pages: ${Number(o.pages) || 0}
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

          ${o.fileUrl
            ? `<a href="${esc(o.fileUrl)}" target="_blank" rel="noopener">${esc(o.originalFile || "Open PDF")}</a>`
            : `<p>PDF link उपलब्ध नहीं है</p>`}

          <div class="actions">

            <button
              class="secondary"
              onclick="updateOrderStatus('${esc(o.id)}','Printing')">
              Printing
            </button>

            <button
              onclick="updateOrderStatus('${esc(o.id)}','Completed')">
              Completed
            </button>

            <button
              class="light"
              onclick="updateOrderStatus('${esc(o.id)}','Pending')">
              Pending
            </button>

            <button
              class="secondary"
              onclick="sendWhatsApp('${esc(o.id)}')">
              WhatsApp
            </button>

            <button
              class="delete-btn"
              onclick="deleteOrder('${esc(o.id)}')">
              Delete
            </button>

          </div>

        </article>
      `).join("")
      : "<p class='muted'>अभी कोई ऑर्डर नहीं आया है।</p>";

  } catch (e) {
    $("#err").textContent = e.message;
  }
}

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
        body: JSON.stringify({
          status: newStatus
        })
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

// DELETE ORDER + PDF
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
    `इसकी PDF फाइल भी Supabase से Delete हो जाएगी।\n` +
    `यह वापस नहीं आएगा।`
  );

  if (!confirmDelete) return;

  try {
    const r = await fetch(
      `/api/orders/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
        headers: {
          "x-admin-pin": pin
        }
      }
    );

    const data = await r.json();

    if (!r.ok) {
      throw new Error(data.error || "Delete नहीं हुआ");
    }

    alert("ऑर्डर और PDF दोनों Delete हो गए।");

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
    `PDF Pages: ${order.pages || 0}\n` +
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
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

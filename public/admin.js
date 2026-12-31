
let pin = "";
const $ = s => document.querySelector(s);

$("#loginBtn").onclick = async () => {
  pin = $("#pin").value;
  await load();
};

$("#refresh").onclick = load;

async function load() {
  $("#err").textContent = "";
  try {
    const r = await fetch("/api/orders", {
      headers: { "x-admin-pin": pin }
    });

    const data = await r.json();
    if (!r.ok) throw new Error(data.error);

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
          <p>${esc(o.phone)} · Order #${esc(o.id)}</p>
          <p>${o.color === "color" ? "Colour" : "B&W"} · ${o.sides === "double" ? "Both Side" : "Single Side"} · ${o.copies} copy/copies</p>
          <p>Payment: ${o.payment === "online" ? "Online (verify)" : "At shop"}</p>
          ${o.fileUrl
            ? `<a href="${esc(o.fileUrl)}" target="_blank" rel="noopener">${esc(o.originalFile)}</a>`
            : `<p>PDF link उपलब्ध नहीं है</p>`}
          <div class="actions">
            <button class="secondary" onclick="status('${esc(o.id)}','Printing')">Printing</button>
            <button onclick="status('${esc(o.id)}','Completed')">Completed</button>
            <button class="light" onclick="status('${esc(o.id)}','Pending')">Pending</button>
          </div>
        </article>
      `).join("")
      : "<p class='muted'>अभी कोई ऑर्डर नहीं आया है।</p>";

  } catch (e) {
    $("#err").textContent = e.message;
  }
}

window.status = async (id, status) => {
  const r = await fetch(`/api/orders/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "x-admin-pin": pin
    },
    body: JSON.stringify({ status })
  });

  if (!r.ok) alert("Status update नहीं हुआ");
  else load();
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

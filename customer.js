const form = document.querySelector("#orderForm");
form.addEventListener("submit", async e => {
  e.preventDefault();
  const button = document.querySelector("#submit"), msg = document.querySelector("#message");
  button.disabled = true; button.textContent = "अपलोड हो रहा है…"; msg.textContent = "";
  try {
    const response = await fetch("/api/orders", { method: "POST", body: new FormData(form) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "अपलोड नहीं हुआ");
    msg.className = "success"; msg.textContent = `ऑर्डर भेज दिया गया! आपका Order ID: ${data.id}`;
    form.reset();
  } catch (err) { msg.className = "error"; msg.textContent = err.message; }
  finally { button.disabled = false; button.textContent = "PDF भेजें"; }
});
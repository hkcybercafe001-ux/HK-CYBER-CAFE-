
document.addEventListener("DOMContentLoaded", () => {

  // PDF UPLOAD
  const form = document.querySelector("#orderForm");

  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      const button = document.querySelector("#submit");
      const msg = document.querySelector("#message");

      button.disabled = true;
      button.textContent = "अपलोड हो रहा है…";
      msg.textContent = "";

      try {
        const response = await fetch("/api/orders", {
          method: "POST",
          body: new FormData(form)
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "अपलोड नहीं हुआ");
        }

        msg.className = "success";
        msg.textContent =
          `ऑर्डर भेज दिया गया! आपका Order ID: ${data.id}`;

        form.reset();

      } catch (err) {
        msg.className = "error";
        msg.textContent = err.message;

      } finally {
        button.disabled = false;
        button.textContent = "PDF भेजें";
      }
    });
  }

  // ORDER TRACKING
  const trackForm = document.querySelector("#trackForm");

  if (trackForm) {
    trackForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const button = document.querySelector("#trackButton");
      const msg = document.querySelector("#trackMessage");
      const result = document.querySelector("#trackResult");

      button.disabled = true;
      button.textContent = "चेक हो रहा है…";
      msg.className = "";
      msg.textContent = "";
      result.hidden = true;

      try {
        const id = trackForm.querySelector('[name="id"]').value.trim().toUpperCase();
        const phone = trackForm.querySelector('[name="phone"]').value.trim();

        const response = await fetch("/api/orders/track", {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ id, phone })
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "ऑर्डर नहीं मिला");
        }

        const order = data.order;

        document.querySelector("#resultId").textContent = order.id;
        document.querySelector("#resultCustomer").textContent = order.customer;
        document.querySelector("#resultDate").textContent =
          new Date(order.createdAt).toLocaleString("hi-IN");

        document.querySelector("#resultColor").textContent =
          order.color === "color" ? "Colour" : "Black & White";

        document.querySelector("#resultSides").textContent =
          order.sides === "double" ? "Both Side" : "Single Side";

        document.querySelector("#resultCopies").textContent = order.copies;

        const statuses = {
          Pending: "पेंडिंग — ऑर्डर प्राप्त हुआ",
          Printing: "प्रिंटिंग — प्रिंट हो रहा है",
          Completed: "Completed — ऑर्डर तैयार है"
        };

        document.querySelector("#resultStatus").textContent =
          statuses[order.status] || order.status;

        result.hidden = false;

      } catch (err) {
        msg.className = "error";
        msg.textContent = err.message;

      } finally {
        button.disabled = false;
        button.textContent = "Track Order";
      }
    });
  }

});

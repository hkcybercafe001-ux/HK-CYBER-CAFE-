
document.addEventListener("DOMContentLoaded", () => {

  const form = document.querySelector("#orderForm");

  let pdfPages = 0;
  let pdfLoading = false;
  let selectedIsPdf = false;

  if (form) {
    const pdfInput = form.querySelector('input[name="pdf"]');
    const colorInput = form.querySelector('[name="color"]');
    const sidesInput = form.querySelector('[name="sides"]');
    const copiesInput = form.querySelector('[name="copies"]');
    const submitButton = document.querySelector("#submit");
    const message = document.querySelector("#message");

    const pageInfo = document.querySelector("#pdfPageInfo");
    const priceInfo = document.querySelector("#priceInfo");

    function calculatePrice() {
      const color = colorInput.value;
      const sides = sidesInput.value;
      const copies = Math.max(
        1,
        Math.min(100, Number(copiesInput.value) || 1)
      );

      let rate;
      let quantity;

      if (sides === "double") {
        quantity = Math.ceil(pdfPages / 2) * copies;
        rate = color === "color" ? 30 : 15;
      } else {
        quantity = pdfPages * copies;
        rate = color === "color" ? 20 : 10;
      }

      return quantity * rate;
    }

    function updatePrice() {
      if (!pdfPages) {
        pageInfo.textContent = "PDF या फोटो चुनें";
        priceInfo.textContent = "कुल कीमत: ₹0";
        return;
      }

      const price = calculatePrice();

      pageInfo.textContent =
        `${selectedIsPdf ? "PDF पेज" : "फोटो"}: ${pdfPages} | कॉपी: ${copiesInput.value}`;

      priceInfo.textContent = `कुल कीमत: ₹${price}`;
    }

    if (pdfInput) {
      pdfInput.addEventListener("change", async () => {
        const file = pdfInput.files[0];

        pdfPages = 0;
        selectedIsPdf = false;
        updatePrice();
        message.textContent = "";

        if (!file) return;

        if (file.size > 20 * 1024 * 1024) {
          message.className = "error";
          message.textContent = "फाइल 20 MB से छोटी होनी चाहिए।";
          pdfInput.value = "";
          return;
        }

        const extension = file.name.split(".").pop().toLowerCase();

        const isPdf =
          file.type === "application/pdf" || extension === "pdf";

        const isImage =
          ["image/jpeg", "image/png"].includes(file.type) ||
          ["jpg", "jpeg", "png"].includes(extension);

        if (!isPdf && !isImage) {
          message.className = "error";
          message.textContent = "केवल PDF, JPG, JPEG या PNG चुनें।";
          pdfInput.value = "";
          return;
        }

        if (isImage) {
          pdfPages = 1;
          selectedIsPdf = false;
          updatePrice();
          return;
        }

        if (!window.pdfjsLib) {
          message.className = "error";
          message.textContent =
            "PDF Calculator लोड नहीं हुआ। पेज Refresh करें।";
          pdfInput.value = "";
          return;
        }

        selectedIsPdf = true;
        pdfLoading = true;
        submitButton.disabled = true;

        pageInfo.textContent = "PDF के पेज गिने जा रहे हैं...";

        try {
          const buffer = await file.arrayBuffer();

          const pdf = await pdfjsLib.getDocument({
            data: new Uint8Array(buffer)
          }).promise;

          pdfPages = pdf.numPages;
          updatePrice();

        } catch (error) {
          console.error("PDF page count error:", error);

          message.className = "error";
          message.textContent =
            "PDF पढ़ नहीं पाए। दूसरी PDF चुनकर देखें।";

          pdfInput.value = "";
          pdfPages = 0;
          updatePrice();

        } finally {
          pdfLoading = false;
          submitButton.disabled = false;
        }
      });
    }

    [colorInput, sidesInput, copiesInput].forEach(input => {
      if (input) {
        input.addEventListener("change", updatePrice);
        input.addEventListener("input", updatePrice);
      }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      if (pdfLoading) {
        message.textContent = "कृपया इंतजार करें...";
        return;
      }

      if (!pdfPages) {
        message.className = "error";
        message.textContent = "पहले PDF या फोटो चुनें।";
        return;
      }

      submitButton.disabled = true;
      submitButton.textContent = "अपलोड हो रहा है…";
      message.textContent = "";

      try {
        const formData = new FormData(form);
        formData.append("pages", String(pdfPages));

        const response = await fetch("/api/orders", {
          method: "POST",
          body: formData
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "अपलोड नहीं हुआ");
        }

        message.className = "success";
        message.textContent =
          `ऑर्डर भेज दिया गया! Order ID: ${data.id} | पेज/फोटो: ${data.pages} | कुल कीमत: ₹${data.totalPrice}`;

        form.reset();
        pdfPages = 0;
        selectedIsPdf = false;
        updatePrice();

      } catch (err) {
        message.className = "error";
        message.textContent = err.message;

      } finally {
        submitButton.disabled = false;
        submitButton.textContent = "फाइल भेजें";
      }
    });
  }

  // MOBILE NUMBER TRACKING
  const trackForm = document.querySelector("#trackForm");

  if (trackForm) {
    trackForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const button = document.querySelector("#trackButton");
      const msg = document.querySelector("#trackMessage");
      const result = document.querySelector("#trackResult");

      button.disabled = true;
      button.textContent = "चेक हो रहा है…";
      msg.textContent = "";
      result.hidden = true;

      try {
        const phoneInput =
          trackForm.querySelector('input[name="phone"]');

        const phone = phoneInput.value.trim();

        const response = await fetch("/api/orders/track", {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ phone })
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "ऑर्डर नहीं मिला");
        }

        const order = data.order;

        document.querySelector("#resultId").textContent = order.id;
        document.querySelector("#resultCustomer").textContent =
          order.customer;

        document.querySelector("#resultDate").textContent =
          new Date(order.createdAt).toLocaleString("hi-IN");

        document.querySelector("#resultColor").textContent =
          order.color === "color" ? "Colour" : "Black & White";

        document.querySelector("#resultSides").textContent =
          order.sides === "double" ? "Both Side" : "Single Side";

        document.querySelector("#resultCopies").textContent =
          order.copies;

        const statuses = {
          Pending: "पेंडिंग — ऑर्डर प्राप्त हुआ",
          Printing: "प्रिंटिंग — प्रिंट हो रहा है",
          Completed: "Completed — ऑर्डर तैयार है"
        };

        document.querySelector("#resultStatus").textContent =
          statuses[order.status] || order.status;

        let priceDetails =
          document.querySelector("#resultPriceDetails");

        if (!priceDetails) {
          priceDetails = document.createElement("div");
          priceDetails.id = "resultPriceDetails";
          result.appendChild(priceDetails);
        }

        priceDetails.innerHTML = "";

        const pageLine = document.createElement("p");
        pageLine.textContent =
          `पेज / फोटो: ${order.pages || 0}`;

        const totalLine = document.createElement("p");
        totalLine.textContent =
          `कुल कीमत: ₹${Number(order.totalPrice || 0)}`;

        priceDetails.append(pageLine, totalLine);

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

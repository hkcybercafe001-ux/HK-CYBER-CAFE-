
document.addEventListener("DOMContentLoaded", () => {

  // PDF PAGE COUNTER AND PRICE CALCULATOR
  const form = document.querySelector("#orderForm");

  let pdfPages = 0;
  let pdfLoading = false;

  if (form) {
    const pdfInput = form.querySelector('input[name="pdf"]');
    const colorInput = form.querySelector('[name="color"]');
    const sidesInput = form.querySelector('[name="sides"]');
    const copiesInput = form.querySelector('[name="copies"]');
    const submitButton = document.querySelector("#submit");
    const message = document.querySelector("#message");

    // Calculator display अपने आप बनाना
    const priceBox = document.createElement("div");
    priceBox.style.cssText =
      "padding:14px;margin:12px 0;background:#f0f7ff;border:1px solid #b8d8ff;border-radius:10px;";

    priceBox.innerHTML = `
      <strong>आपके प्रिंट का अनुमानित बिल</strong>
      <p id="pdfPageInfo">PDF चुनें</p>
      <p id="priceInfo">कुल कीमत: ₹0</p>
    `;

    if (pdfInput) {
      pdfInput.closest("label").insertAdjacentElement(
        "afterend",
        priceBox
      );
    }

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

      return {
        quantity,
        total: quantity * rate
      };
    }

    function updatePrice() {
      const pageInfo = document.querySelector("#pdfPageInfo");
      const priceInfo = document.querySelector("#priceInfo");

      if (!pdfPages) {
        pageInfo.textContent = "PDF चुनें";
        priceInfo.textContent = "कुल कीमत: ₹0";
        return;
      }

      const price = calculatePrice();

      pageInfo.textContent =
        `PDF पेज: ${pdfPages} | कॉपी: ${copiesInput.value}`;

      priceInfo.textContent =
        `कुल कीमत: ₹${price.total}`;
    }

    // PDF चुनने पर पेज गिनना
    if (pdfInput) {
      pdfInput.addEventListener("change", async () => {
        const file = pdfInput.files[0];

        pdfPages = 0;
        updatePrice();
        message.textContent = "";

        if (!file) return;

        if (
          file.type !== "application/pdf" &&
          !file.name.toLowerCase().endsWith(".pdf")
        ) {
          message.className = "error";
          message.textContent = "कृपया PDF फाइल चुनें।";
          pdfInput.value = "";
          return;
        }

        if (!window.pdfjsLib) {
          message.className = "error";
          message.textContent =
            "PDF Calculator लोड नहीं हुआ। पेज Refresh करें।";
          return;
        }

        pdfLoading = true;
        submitButton.disabled = true;

        document.querySelector("#pdfPageInfo").textContent =
          "PDF के पेज गिने जा रहे हैं...";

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

    // विकल्प बदलने पर कीमत बदलना
    [colorInput, sidesInput, copiesInput].forEach(input => {
      if (input) {
        input.addEventListener("change", updatePrice);
        input.addEventListener("input", updatePrice);
      }
    });

    // PDF UPLOAD
    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      if (pdfLoading) {
        message.textContent = "कृपया PDF पेज गिनने तक इंतजार करें।";
        return;
      }

      if (!pdfPages) {
        message.className = "error";
        message.textContent = "पहले सही PDF फाइल चुनें।";
        return;
      }

      submitButton.disabled = true;
      submitButton.textContent = "अपलोड हो रहा है…";
      message.textContent = "";

      try {
        const formData = new FormData(form);

        // पेज की संख्या server को भेजना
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
          `ऑर्डर भेज दिया गया! Order ID: ${data.id} | पेज: ${data.pages} | कुल कीमत: ₹${data.totalPrice}`;

        form.reset();
        pdfPages = 0;
        updatePrice();

      } catch (err) {
        message.className = "error";
        message.textContent = err.message;

      } finally {
        submitButton.disabled = false;
        submitButton.textContent = "PDF भेजें";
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

        // Tracking में कीमत और पेज दिखाना
        let priceDetails = document.querySelector("#resultPriceDetails");

        if (!priceDetails) {
          priceDetails = document.createElement("div");
          priceDetails.id = "resultPriceDetails";
          result.appendChild(priceDetails);
        }

        priceDetails.innerHTML = "";

        const pageLine = document.createElement("p");
        pageLine.textContent = `PDF पेज: ${order.pages || 0}`;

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

// ग्राहक का ऑर्डर सिर्फ मोबाइल नंबर से ट्रैक करना
app.post("/api/orders/track", async (req, res) => {
  try {
    const cleanPhone = String(req.body.phone || "").replace(/\D/g, "");

    if (cleanPhone.length < 10 || cleanPhone.length > 15) {
      return res.status(400).json({
        error: "सही मोबाइल नंबर डालें"
      });
    }

    // पहले सीधे मोबाइल नंबर से ऑर्डर खोजें
    let response = await supabaseRequest(
      `/rest/v1/orders?phone=eq.${encodeURIComponent(cleanPhone)}&select=id,customer,phone,color,sides,copies,payment,status,created_at&order=created_at.desc`
    );

    let rows = await response.json();

    // पुराने ऑर्डर में मोबाइल नंबर के साथ +91 या स्पेस हो सकते हैं
    if (!rows.length) {
      response = await supabaseRequest(
        "/rest/v1/orders?select=id,customer,phone,color,sides,copies,payment,status,created_at&order=created_at.desc"
      );

      const allRows = await response.json();

      rows = allRows.filter(order =>
        String(order.phone || "").replace(/\D/g, "") === cleanPhone
      );
    }

    if (!rows.length) {
      return res.status(404).json({
        error: "इस मोबाइल नंबर से कोई ऑर्डर नहीं मिला।"
      });
    }

    // सबसे नया ऑर्डर दिखाएँ
    const order = rows[0];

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

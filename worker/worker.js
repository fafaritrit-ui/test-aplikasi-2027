export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    // HELPER WAKTU WIB (Asia/Jakarta GMT+7) PRESISI
    function getWIBTimestamp() {
      const now = new Date();
      const jkt = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
      const YYYY = jkt.getFullYear();
      const MM = String(jkt.getMonth() + 1).padStart(2, '0');
      const DD = String(jkt.getDate()).padStart(2, '0');
      const hh = String(jkt.getHours()).padStart(2, '0');
      const mm = String(jkt.getMinutes()).padStart(2, '0');
      const ss = String(jkt.getSeconds()).padStart(2, '0');
      return `${YYYY}-${MM}-${DD} ${hh}:${mm}:${ss}`;
    }

    const DEFAULT_FOOTER = "BNI : 4030560332\nMandiri : 1780002169163\na/n CV. MULTIMEDIA TRIWIRA PROMOSINDO\nProses Order Setelah Pembayaran\nTerima Kasih Atas Kunjungan Anda";

    try {
      // 1. CHECK LOGIN
      if (url.pathname === "/api/checkLogin" && request.method === "POST") {
        const { username, password } = await request.json();
        const user = await env.DB.prepare(
          "SELECT id, username, role FROM users WHERE LOWER(username) = LOWER(?) AND password = ?"
        ).bind(username, password).first();

        if (user) {
          return Response.json({ success: true, user }, { headers: corsHeaders });
        }
        return Response.json({ success: false, message: "Username/Password Salah!" }, { headers: corsHeaders });
      }

      // 2. GET MASTER DATA
      if (url.pathname === "/api/getMasterData" && request.method === "GET") {
        const { results: categoriesRaw } = await env.DB.prepare("SELECT Category FROM category").all();
        const categories = categoriesRaw ? categoriesRaw.map(c => c.Category) : [];

        const { results: productsRaw } = await env.DB.prepare("SELECT * FROM products").all();
        const products = (productsRaw || []).map(p => ({
          ...p,
          priceReseller: p.resellerPrice || p.priceReseller || p.price
        }));

        const { results: users } = await env.DB.prepare("SELECT id, username, role FROM users").all();
        const { results: customers } = await env.DB.prepare("SELECT * FROM customers").all();

        const { results: settingsRaw } = await env.DB.prepare("SELECT key, value FROM settings").all();
        let settings = {};
        if (settingsRaw) settingsRaw.forEach(r => settings[r.key] = r.value);

        return Response.json({ categories, products, users, customers, settings }, { headers: corsHeaders });
      }

      // 3. GET REPORT DATA
      if (url.pathname === "/api/getReportData" && request.method === "GET") {
        const { results: rawOrders } = await env.DB.prepare("SELECT * FROM orders ORDER BY createdAt DESC").all();
        const { results: rawExpenses } = await env.DB.prepare("SELECT * FROM expenses ORDER BY createdAt DESC").all();
        const { results: rawDetails } = await env.DB.prepare("SELECT * FROM order_details ORDER BY id ASC").all();
        const { results: rawPayments } = await env.DB.prepare("SELECT * FROM payments ORDER BY tanggal DESC").all();

        let orders = (rawOrders || []).map(o => {
          let payHistory = [];
          try { payHistory = JSON.parse(o.Paidhistory || "[]"); } catch (e) { payHistory = []; }
          return {
            id: o.id,
            name: o.customerName,
            customerName: o.customerName,
            date: o.createdAt,
            createdAt: o.createdAt,
            updatedAt: o.updatedAt || o.createdAt,
            items: o.items || "[]",
            total: o.totalCost,
            totalCost: o.totalCost,
            paid: o.paidAmount,
            paidAmount: o.paidAmount,
            status: o.paymentStatus,
            paymentStatus: o.paymentStatus,
            method: o.paymentMethod,
            paymentMethod: o.paymentMethod,
            jenis: o.jenis || "",
            kasir: o.input || "Kasir",
            input: o.input || "Kasir",
            payHistory: payHistory,
            Paidhistory: o.Paidhistory || "[]",
            roundAmount: o.pembulatan || 0,
            pembulatan: o.pembulatan || 0,
            discount: o.Diskon || 0,
            Diskon: o.Diskon || 0
          };
        });

        let expenses = (rawExpenses || []).map(e => ({
          id: e.id,
          desc: e.description,
          description: e.description,
          cost: e.cost,
          date: e.createdAt,
          createdAt: e.createdAt
        }));

        let cashFlowList = [];
        (rawPayments || []).forEach(p => {
          cashFlowList.push({
            date: p.tanggal,
            type: "Masuk",
            desc: `Order: ${p.nama_pelanggan} (${p.id_order}) [${p.jenis_pembayaran}]`,
            method: p.metode_bayar,
            amount: p.jumlah_bayar
          });
        });

        expenses.forEach(e => {
          cashFlowList.push({
            date: e.date,
            type: "Keluar",
            desc: "Pengeluaran: " + e.description,
            method: "Cash",
            amount: e.cost
          });
        });

        cashFlowList.sort((a, b) => new Date(b.date) - new Date(a.date));

        let orderDateMap = {};
        orders.forEach(o => { orderDateMap[o.id] = o.date; });

        let rawOrderDetails = (rawDetails || []).map(d => ({
          id: d.id,
          orderId: d.id_order,
          id_order: d.id_order,
          nama: d.nama_produk,
          nama_produk: d.nama_produk,
          kategori: d.kategori || "Umum",
          panjang: d.panjang || 0,
          lebar: d.lebar || 0,
          qty: d.qty,
          totalM2: d.total_m2,
          total_m2: d.total_m2,
          harga_satuan: d.harga_satuan || 0,
          price: d.harga_satuan || 0,
          subtotal: d.subtotal,
          date: orderDateMap[d.id_order] || ""
        }));

        return Response.json({ orders, expenses, cashFlowList, rawOrderDetails }, { headers: corsHeaders });
      }

      // 4. SAVE ORDER
      if (url.pathname === "/api/saveOrderFromApp" && request.method === "POST") {
        const data = await request.json();
        let nominalBayar = Number(data.paidAmount ?? data.paid ?? 0);
        let totalBelanja = Number(data.totalCost || 0);
        const orderTime = data.createdAt || getWIBTimestamp();

        const payHistory = [];
        if (nominalBayar > 0) {
          payHistory.push({
            date: orderTime,
            amount: nominalBayar,
            method: data.paymentMethod,
            type: nominalBayar >= totalBelanja ? "Pelunasan Langsung" : "DP Awal"
          });
        }

        await env.DB.prepare(
          `INSERT INTO orders (id, customerName, createdAt, items, totalCost, paidAmount, paymentStatus, paymentMethod, updatedAt, jenis, status, input, Paidhistory, pembulatan, Diskon)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          data.id, data.customerName, orderTime, JSON.stringify(data.items), totalBelanja, nominalBayar,
          data.paymentStatus, data.paymentMethod, orderTime, data.customerType || "Umum", "Antrean",
          data.kasirUser || "owner", JSON.stringify(payHistory), Number(data.roundAmount || 0), Number(data.discount || 0)
        ).run();

        if (Array.isArray(data.items) && data.items.length > 0) {
          for (let item of data.items) {
            let panjang = Number(item.length || item.panjang || item.p || 0);
            let lebar = Number(item.width || item.lebar || item.l || 0);
            let qty = Number(item.qty || item.quantity || 1);

            let itemDescStr = item.desc || "";
            if (panjang === 0 && lebar === 0 && itemDescStr) {
              let match = itemDescStr.match(/([\d\.]+)\s*[xX]\s*([\d\.]+)/);
              if (match) {
                panjang = parseFloat(match[1]) || 0;
                lebar = parseFloat(match[2]) || 0;
              }
            }

            let totalM2 = (panjang > 0 && lebar > 0) ? (panjang * lebar * qty) : 0;
            let kategori = item.category || item.kategori || (totalM2 > 0 ? "Outdoor" : "Satuan");
            let hargaSatuan = Number(item.price || item.harga || item.unitPrice || 0);
            let subtotal = Number(item.subTotal || item.subtotal || (hargaSatuan * (totalM2 > 0 ? totalM2 : qty)));

            await env.DB.prepare(
              `INSERT INTO order_details (id_order, nama_produk, kategori, panjang, lebar, qty, total_m2, harga_satuan, subtotal)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(data.id, item.name || item.nama || "Produk", kategori, panjang, lebar, qty, totalM2, hargaSatuan, subtotal).run();
          }
        }

        if (nominalBayar > 0) {
          let paymentType = (totalBelanja > 0 && nominalBayar >= totalBelanja) ? "Pelunasan Langsung" : "DP Awal";
          let payId = "PAY-" + Date.now();
          await env.DB.prepare(
            `INSERT INTO payments (id_payment, tanggal, id_order, nama_pelanggan, jumlah_bayar, metode_bayar, jenis_pembayaran)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).bind(payId, orderTime, data.id, data.customerName || "Umum", nominalBayar, data.paymentMethod || "Cash", paymentType).run();
        }

        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // 5. UPDATE PAYMENT STATUS
      if (url.pathname === "/api/updatePaymentStatusFromApp" && request.method === "POST") {
        const { id, status, totalPaid, method, addPaidAmount, payDateStr } = await request.json();
        const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();

        if (order) {
          let nowFormatted = payDateStr || getWIBTimestamp();
          let payHistory = [];
          try { payHistory = JSON.parse(order.Paidhistory || "[]"); } catch (e) { payHistory = []; }

          payHistory.push({
            date: nowFormatted,
            amount: addPaidAmount,
            method: method,
            type: "Pelunasan Sisa"
          });

          await env.DB.prepare(
            `UPDATE orders SET paidAmount = ?, paymentStatus = ?, paymentMethod = ?, updatedAt = ?, Paidhistory = ? WHERE id = ?`
          ).bind(totalPaid, status, method, nowFormatted, JSON.stringify(payHistory), id).run();

          if (Number(addPaidAmount) > 0) {
            let payId = "PAY-" + Date.now();
            await env.DB.prepare(
              `INSERT INTO payments (id_payment, tanggal, id_order, nama_pelanggan, jumlah_bayar, metode_bayar, jenis_pembayaran)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            ).bind(payId, nowFormatted, id, order.customerName || "Umum", Number(addPaidAmount), method || "Cash", "Pelunasan Sisa").run();
          }
        }

        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // 6. DELETE ORDER
      if (url.pathname === "/api/deleteOrderFromApp" && request.method === "POST") {
        const { id } = await request.json();
        await env.DB.prepare("DELETE FROM orders WHERE id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM order_details WHERE id_order = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM payments WHERE id_order = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // 7. GET & SAVE SHOP SETTINGS (TERMASUK PRINTER WIDTH & FOOTER REKENING)
      if (url.pathname === "/api/getShopSettings" && request.method === "GET") {
        const { results } = await env.DB.prepare("SELECT key, value FROM settings").all();
        let map = {};
        if (results) results.forEach(r => map[r.key] = r.value);
        return Response.json({
          shopName: map.shopName || map.Sketsa || "TEST APLIKASI 2027",
          address: map.address || "Gresik",
          phone: map.phone || "-",
          logoUrl: map.logoUrl || "",
          printerWidth: map.printerWidth || "80mm",
          receiptFooter: map.receiptFooter !== undefined ? map.receiptFooter : DEFAULT_FOOTER
        }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/saveShopSettings" && request.method === "POST") {
        const { shopName, address, phone, logoUrl, printerWidth, receiptFooter } = await request.json();
        const batch = [
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('shopName', ?)").bind(shopName || ""),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('address', ?)").bind(address || ""),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('phone', ?)").bind(phone || ""),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('logoUrl', ?)").bind(logoUrl || ""),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('printerWidth', ?)").bind(printerWidth || "80mm"),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('receiptFooter', ?)").bind(receiptFooter !== undefined ? receiptFooter : DEFAULT_FOOTER)
        ];
        await env.DB.batch(batch);
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // 8. CRUD EXPENSE, PRODUCT, USER, CUSTOMER
      if (url.pathname === "/api/saveExpenseFromApp" && request.method === "POST") {
        const data = await request.json();
        const expenseTime = data.createdAt || getWIBTimestamp();
        await env.DB.prepare("INSERT OR REPLACE INTO expenses (id, description, cost, createdAt) VALUES (?, ?, ?, ?)").bind(data.id, data.description, data.cost, expenseTime).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/deleteExpenseFromApp" && request.method === "POST") {
        const { id } = await request.json();
        await env.DB.prepare("DELETE FROM expenses WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/saveProductData" && request.method === "POST") {
        const data = await request.json();
        await env.DB.prepare("INSERT OR REPLACE INTO products (id, name, category, price, resellerPrice, calculationMethod) VALUES (?, ?, ?, ?, ?, ?)").bind(data.id, data.name, data.category || "Umum", data.price, data.priceReseller, data.calculationMethod).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/deleteProductData" && request.method === "POST") {
        const { id } = await request.json();
        await env.DB.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/saveUserData" && request.method === "POST") {
        const data = await request.json();
        if (data.password && data.password.trim() !== "") {
          await env.DB.prepare("INSERT OR REPLACE INTO users (id, username, password, role, createdAt) VALUES (?, ?, ?, ?, ?)").bind(data.id, data.username, data.password, data.role, getWIBTimestamp()).run();
        } else {
          await env.DB.prepare("UPDATE users SET username = ?, role = ? WHERE id = ?").bind(data.username, data.role, data.id).run();
        }
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/deleteUserData" && request.method === "POST") {
        const { id } = await request.json();
        await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/saveCustomerData" && request.method === "POST") {
        const data = await request.json();
        await env.DB.prepare("INSERT OR REPLACE INTO customers (id, name, phone, type) VALUES (?, ?, ?, ?)").bind(data.id, data.name, data.phone, data.type).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/deleteCustomerData" && request.method === "POST") {
        const { id } = await request.json();
        await env.DB.prepare("DELETE FROM customers WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      return new Response("Not Found", { status: 404, headers: corsHeaders });

    } catch (e) {
      return Response.json({ error: e.message }, { status: 500, headers: corsHeaders });
    }
  }
};

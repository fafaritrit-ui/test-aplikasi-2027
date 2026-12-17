export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    // ==================== KONFIGURASI CORS ====================
    const allowedOrigins = (env.ALLOWED_ORIGINS || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    const isAllowedOrigin = allowedOrigins.includes(origin);
    const corsHeaders = {
      "Access-Control-Allow-Origin": isAllowedOrigin ? origin : (allowedOrigins[0] || "null"),
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Vary": "Origin"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: isAllowedOrigin ? 204 : 403, headers: corsHeaders });
    }

    // ==================== HELPER UMUM ====================
    function getWIBTimestamp() {
      const now = new Date();
      const jkt = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
      const YYYY = jkt.getFullYear();
      const MM = String(jkt.getMonth() + 1).padStart(2, "0");
      const DD = String(jkt.getDate()).padStart(2, "0");
      const hh = String(jkt.getHours()).padStart(2, "0");
      const mm = String(jkt.getMinutes()).padStart(2, "0");
      const ss = String(jkt.getSeconds()).padStart(2, "0");
      return `${YYYY}-${MM}-${DD} ${hh}:${mm}:${ss}`;
    }

    // Safe JSON parser -> 400 Bad Request jika JSON rusak
    async function parseJsonBody(req) {
      try {
        return { ok: true, data: await req.json() };
      } catch (e) {
        return { ok: false, response: Response.json({ success: false, message: "Format JSON tidak valid." }, { status: 400, headers: corsHeaders }) };
      }
    }

    // Sorting tanggal aman Safari (tanpa new Date("YYYY-MM-DD HH:mm:ss"))
    function compareDateDesc(a, b) {
      const sa = String(a || "").trim().replace(" ", "T");
      const sb = String(b || "").trim().replace(" ", "T");
      if (sb > sa) return 1;
      if (sb < sa) return -1;
      return 0;
    }

    // ==================== HELPER CRYPTO (PBKDF2 & HMAC) ====================
    const enc = new TextEncoder();
    const dec = new TextDecoder();

    function bytesToBase64Url(bytes) {
      let binary = "";
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }

    function base64UrlToBytes(b64url) {
      let b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }

    function timingSafeEqual(a, b) {
      if (a.length !== b.length) return false;
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
      return diff === 0;
    }

    const PBKDF2_ITERATIONS = 100000;

    async function hashPassword(password) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const keyMaterial = await crypto.subtle.importKey(
        "raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]
      );
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
        keyMaterial,
        256
      );
      return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(bits))}`;
    }

    async function verifyPassword(password, stored) {
      if (!stored) return { ok: false, needsUpgrade: false };
      if (stored.startsWith("pbkdf2$")) {
        const parts = stored.split("$");
        if (parts.length !== 4) return { ok: false, needsUpgrade: false };
        const iterations = parseInt(parts[1], 10);
        const salt = base64UrlToBytes(parts[2]);
        const expectedHash = parts[3];

        const keyMaterial = await crypto.subtle.importKey(
          "raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]
        );
        const bits = await crypto.subtle.deriveBits(
          { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
          keyMaterial,
          256
        );
        const actualHash = bytesToBase64Url(new Uint8Array(bits));
        return { ok: timingSafeEqual(actualHash, expectedHash), needsUpgrade: false };
      }
      const ok = timingSafeEqual(String(password), String(stored));
      return { ok, needsUpgrade: ok };
    }

    async function getHmacKey() {
      if (!env.AUTH_SECRET) throw new Error("AUTH_SECRET belum dikonfigurasi");
      return crypto.subtle.importKey(
        "raw", enc.encode(env.AUTH_SECRET),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign", "verify"]
      );
    }

    async function signToken(user) {
      const payload = {
        id: user.id,
        username: user.username,
        role: (user.role || "").toLowerCase(),
        exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24)
      };
      const headerB64 = bytesToBase64Url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
      const payloadB64 = bytesToBase64Url(enc.encode(JSON.stringify(payload)));
      const data = `${headerB64}.${payloadB64}`;
      const key = await getHmacKey();
      const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
      return `${data}.${bytesToBase64Url(new Uint8Array(sig))}`;
    }

    async function verifyAuth(req) {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader.startsWith("Bearer ")) return null;
      const token = authHeader.slice(7).trim();
      const parts = token.split(".");
      if (parts.length !== 3) return null;

      try {
        const data = `${parts[0]}.${parts[1]}`;
        const sigBytes = base64UrlToBytes(parts[2]);
        const key = await getHmacKey();
        const valid = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(data));
        if (!valid) return null;

        const payload = JSON.parse(dec.decode(base64UrlToBytes(parts[1])));
        if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;

        // Cek ulang ke database: role terbaru dipakai, user yang sudah dihapus langsung ditolak
        const fresh = await env.DB.prepare("SELECT id, username, role FROM users WHERE id = ?")
          .bind(payload.id).first();
        if (!fresh) return null;
        return { id: fresh.id, username: fresh.username, role: (fresh.role || "").toLowerCase(), exp: payload.exp };
      } catch (e) {
        return null;
      }
    }

    function requireRole(user, allowedRoles) {
      return allowedRoles.includes((user.role || "").toLowerCase());
    }

    function unauthorized(msg = "Sesi tidak valid atau telah berakhir. Silakan login ulang.") {
      return Response.json({ success: false, message: msg }, { status: 401, headers: corsHeaders });
    }

    function forbidden(msg = "Akses ditolak. Role Anda tidak memiliki izin untuk aksi ini.") {
      return Response.json({ success: false, message: msg }, { status: 403, headers: corsHeaders });
    }

    // ==================== KEAMANAN: KONSTANTA & AUDIT ====================
    const ALLOWED_ROLES = ["admin", "owner", "supervisor", "spv", "kasir", "operator"];
    const LOGIN_MAX_FAIL = 5;
    const LOGIN_LOCK_MS = 5 * 60 * 1000;

    async function logAudit(actor, action, targetId, detail) {
      try {
        await env.DB.prepare(
          "INSERT INTO audit_log (actor, action, targetId, detail, createdAt) VALUES (?, ?, ?, ?, ?)"
        ).bind(actor || "-", action, String(targetId || ""), detail || "", getWIBTimestamp()).run();
      } catch (e) {
        console.error("Gagal menulis audit log:", e);
      }
    }

    const DEFAULT_FOOTER =
      "BNI : 4030560332\nMandiri : 1780002169163\na/n CV. MULTIMEDIA TRIWIRA PROMOSINDO\nProses Order Setelah Pembayaran\nTerima Kasih Atas Kunjungan Anda";

    try {
      // ==================== ENDPOINT PUBLIK ====================
      // 1. CHECK LOGIN
      if (url.pathname === "/api/checkLogin" && request.method === "POST") {
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const { username, password } = parsed.data;
        if (!username || !password) {
          return Response.json({ success: false, message: "Username dan password wajib diisi!" }, { status: 400, headers: corsHeaders });
        }

        // Cek kunci sementara akibat terlalu banyak percobaan gagal
        // Kunci berdasarkan kombinasi IP + username: akun tetap bisa dipakai dari tempat lain
        const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
        const loginKey = clientIp + "|" + String(username).trim().toLowerCase();
        const nowMs = Date.now();
        let attempt = null;
        try {
          attempt = await env.DB.prepare(
            "SELECT failCount, lockedUntil FROM login_attempts WHERE username = ?"
          ).bind(loginKey).first();
        } catch (e) {
          console.error("Tabel login_attempts belum siap (jalankan schema.sql --remote):", e);
        }
        if (attempt && Number(attempt.lockedUntil) > nowMs) {
          const sisaMenit = Math.ceil((Number(attempt.lockedUntil) - nowMs) / 60000);
          return Response.json(
            { success: false, message: `Terlalu banyak percobaan gagal. Coba lagi dalam ${sisaMenit} menit.` },
            { status: 429, headers: corsHeaders }
          );
        }

        const userRow = await env.DB.prepare(
          "SELECT id, username, password, role FROM users WHERE LOWER(username) = LOWER(?)"
        ).bind(username).first();

        if (!userRow) {
          return Response.json({ success: false, message: "Username/Password Salah!" }, { status: 401, headers: corsHeaders });
        }

        const check = await verifyPassword(password, userRow.password);
        if (!check.ok) {
          const prevFail = attempt ? Number(attempt.failCount || 0) : 0;
          const fail = prevFail + 1;
          const locking = fail >= LOGIN_MAX_FAIL;
          try {
            await env.DB.prepare(
              "INSERT INTO login_attempts (username, failCount, lockedUntil) VALUES (?, ?, ?) " +
              "ON CONFLICT(username) DO UPDATE SET failCount = excluded.failCount, lockedUntil = excluded.lockedUntil"
            ).bind(loginKey, locking ? 0 : fail, locking ? nowMs + LOGIN_LOCK_MS : 0).run();
          } catch (e) {
            console.error("Gagal mencatat percobaan login:", e);
          }
          return Response.json({ success: false, message: "Username/Password Salah!" }, { status: 401, headers: corsHeaders });
        }

        if (check.needsUpgrade) {
          const newHash = await hashPassword(password);
          await env.DB.prepare("UPDATE users SET password = ? WHERE id = ?")
            .bind(newHash, userRow.id).run();
        }

        // Login berhasil: reset hitungan percobaan gagal
        try {
          await env.DB.prepare("DELETE FROM login_attempts WHERE username = ?").bind(loginKey).run();
        } catch (e) {
          console.error("Gagal mereset percobaan login:", e);
        }

        const userSafe = { id: userRow.id, username: userRow.username, role: userRow.role };
        const token = await signToken(userSafe);
        return Response.json({ success: true, user: userSafe, token }, { headers: corsHeaders });
      }

      // 2. GET SHOP SETTINGS (Publik, fallback map.Sketsa dihapus)
      if (url.pathname === "/api/getShopSettings" && request.method === "GET") {
        const { results } = await env.DB.prepare("SELECT key, value FROM settings").all();
        let map = {};
        if (results) results.forEach(r => map[r.key] = r.value);
        return Response.json({
          shopName: map.shopName || "TEST APLIKASI 2027",
          address: map.address || "Gresik",
          phone: map.phone || "-",
          logoUrl: map.logoUrl || "",
          printerWidth: map.printerWidth || "80mm",
          receiptFooter: map.receiptFooter !== undefined ? map.receiptFooter : DEFAULT_FOOTER,
          appTitle: map.appTitle || map.shopName || "TEST APLIKASI 2027",
          faviconUrl: map.faviconUrl || "",
        }, { headers: corsHeaders });
      }

      // ==================== MIDDLEWARE AUTENTIKASI ====================
      const authUser = await verifyAuth(request);
      if (!authUser) return unauthorized();

      const ROLES_ALL_OPERATIONAL = ["admin", "owner", "supervisor", "spv", "kasir"];
      const ROLES_MANAGE_FINANCE = ["admin", "owner", "supervisor", "spv"];
      const ROLES_MANAGE_MASTER = ["admin", "owner"];
      const ROLES_ADMIN_ONLY = ["admin"];

      // 3. GET MASTER DATA
      if (url.pathname === "/api/getMasterData" && request.method === "GET") {
        if (!requireRole(authUser, ROLES_ALL_OPERATIONAL)) return forbidden();

        const { results: categoriesRaw } = await env.DB.prepare("SELECT Category FROM category").all();
        const categories = categoriesRaw ? categoriesRaw.map(c => c.Category) : [];

        const { results: productsRaw } = await env.DB.prepare("SELECT * FROM products").all();
        const products = (productsRaw || []).map(p => ({
          ...p,
          priceReseller: p.resellerPrice || p.priceReseller || p.price
        }));

        let users = [];
        if (requireRole(authUser, ROLES_ADMIN_ONLY)) {
          const { results: usersRes } = await env.DB.prepare("SELECT id, username, role FROM users").all();
          users = usersRes || [];
        }

        const { results: customers } = await env.DB.prepare("SELECT * FROM customers").all();
        const { results: settingsRaw } = await env.DB.prepare("SELECT key, value FROM settings").all();
        let settings = {};
        if (settingsRaw) settingsRaw.forEach(r => settings[r.key] = r.value);

        return Response.json({ categories, products, users, customers, settings }, { headers: corsHeaders });
      }

      // 4. GET REPORT DATA (mendukung filter ?from=YYYY-MM-DD&to=YYYY-MM-DD)
      if (url.pathname === "/api/getReportData" && request.method === "GET") {
        const isOperator = authUser.role === "operator";
        if (!isOperator && !requireRole(authUser, ROLES_ALL_OPERATIONAL)) return forbidden();

        const fromParam = (url.searchParams.get("from") || "").trim();
        const toParam = (url.searchParams.get("to") || "").trim();
        const hasDateFilter = /^\d{4}-\d{2}-\d{2}$/.test(fromParam) && /^\d{4}-\d{2}-\d{2}$/.test(toParam);
        const fromTs = fromParam + " 00:00:00";
        const toTs = toParam + " 23:59:59";

        const rawOrdersRes = hasDateFilter
          ? await env.DB.prepare("SELECT * FROM orders WHERE createdAt >= ? AND createdAt <= ? ORDER BY createdAt DESC").bind(fromTs, toTs).all()
          : await env.DB.prepare("SELECT * FROM orders ORDER BY createdAt DESC").all();
        const rawOrders = rawOrdersRes.results || [];

        if (isOperator) {
          const orders = rawOrders.map(o => ({
            id: o.id,
            name: o.customerName,
            date: o.createdAt,
            items: o.items || "[]",
            kasir: o.input || "Kasir"
          }));
          return Response.json({ orders, expenses: [], cashFlowList: [], rawOrderDetails: [] }, { headers: corsHeaders });
        }

        // Tiga query berikut tidak saling bergantung, dijalankan bersamaan (1 round trip)
        const [rawExpensesRes, rawPaymentsRes, rawDetailsRes] = await Promise.all([
          hasDateFilter
            ? env.DB.prepare("SELECT * FROM expenses WHERE createdAt >= ? AND createdAt <= ? ORDER BY createdAt DESC").bind(fromTs, toTs).all()
            : env.DB.prepare("SELECT * FROM expenses ORDER BY createdAt DESC").all(),
          hasDateFilter
            ? env.DB.prepare("SELECT * FROM payments WHERE tanggal >= ? AND tanggal <= ? ORDER BY tanggal DESC").bind(fromTs, toTs).all()
            : env.DB.prepare("SELECT * FROM payments ORDER BY tanggal DESC").all(),
          hasDateFilter
            ? env.DB.prepare(
                "SELECT d.* FROM order_details d INNER JOIN orders o ON d.id_order = o.id WHERE o.createdAt >= ? AND o.createdAt <= ? ORDER BY d.id ASC"
              ).bind(fromTs, toTs).all()
            : env.DB.prepare("SELECT * FROM order_details ORDER BY id ASC").all()
        ]);
        const rawExpenses = rawExpensesRes.results || [];
        const rawPayments = rawPaymentsRes.results || [];
        const rawDetails = rawDetailsRes.results || [];

        let orders = rawOrders.map(o => {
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

        let expenses = rawExpenses.map(e => ({
          id: e.id,
          desc: e.description,
          description: e.description,
          cost: e.cost,
          date: e.createdAt,
          createdAt: e.createdAt,
          createdBy: e.createdBy || "-"
        }));

        let cashFlowList = [];
        rawPayments.forEach(p => {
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

        // Sorting tanggal aman Safari
        cashFlowList.sort((a, b) => compareDateDesc(a.date, b.date));

        let orderDateMap = {};
        orders.forEach(o => { orderDateMap[o.id] = o.date; });

        let rawOrderDetails = rawDetails.map(d => ({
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

      // 5. SAVE ORDER (Atomik via env.DB.batch, validasi total & bayar di server, kasir dari token, UUID payment)
      if (url.pathname === "/api/saveOrderFromApp" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_ALL_OPERATIONAL)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const data = parsed.data;

        if (!data.id || !data.customerName || !Array.isArray(data.items) || data.items.length === 0) {
          return Response.json({ success: false, message: "Data pesanan tidak lengkap." }, { status: 400, headers: corsHeaders });
        }

        const orderTime = data.createdAt || getWIBTimestamp();
        const discount = Math.max(0, Number(data.discount || 0));
        const roundAmount = Number(data.roundAmount || 0);
        let nominalBayar = Number(data.paidAmount ?? data.paid ?? 0);
        if (nominalBayar < 0 || !Number.isFinite(nominalBayar)) {
          return Response.json({ success: false, message: "Nominal pembayaran tidak valid." }, { status: 400, headers: corsHeaders });
        }

        // Hitung subtotal & total di server dari item
        let serverSubtotal = 0;
        const detailStmts = [];

        for (let item of data.items) {
          let panjang = Math.max(0, Number(item.length || item.panjang || item.p || 0));
          let lebar = Math.max(0, Number(item.width || item.lebar || item.l || 0));
          let qty = Math.max(1, Number(item.qty || item.quantity || 1));

          let itemDescStr = item.desc || "";
          if (panjang === 0 && lebar === 0 && itemDescStr) {
            let match = itemDescStr.match(/([\d.]+)\s*[xX]\s*([\d.]+)/);
            if (match) {
              panjang = parseFloat(match[1]) || 0;
              lebar = parseFloat(match[2]) || 0;
            }
          }

          let totalM2 = (panjang > 0 && lebar > 0) ? (panjang * lebar * qty) : 0;
          let kategori = item.category || item.kategori || (totalM2 > 0 ? "Outdoor" : "Satuan");
          let hargaSatuan = Math.max(0, Number(item.price || item.harga || item.unitPrice || 0));
          let subtotal = hargaSatuan * (totalM2 > 0 ? totalM2 : qty);
          serverSubtotal += subtotal;

          detailStmts.push(
            env.DB.prepare(
              `INSERT INTO order_details (id_order, nama_produk, kategori, panjang, lebar, qty, total_m2, harga_satuan, subtotal)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(data.id, item.name || item.nama || "Produk", kategori, panjang, lebar, qty, totalM2, hargaSatuan, subtotal)
          );
        }

        const totalBelanja = Math.max(0, serverSubtotal - discount + roundAmount);

        if (nominalBayar > totalBelanja) {
          return Response.json(
            { success: false, message: `Pembayaran (Rp ${nominalBayar.toLocaleString("id-ID")}) melebihi total tagihan (Rp ${totalBelanja.toLocaleString("id-ID")}).` },
            { status: 400, headers: corsHeaders }
          );
        }

        const serverStatus = nominalBayar >= totalBelanja ? "Lunas" : "Belum Lunas";
        const kasirFromToken = authUser.username;

        const payHistory = [];
        if (nominalBayar > 0) {
          payHistory.push({
            date: orderTime,
            amount: nominalBayar,
            method: data.paymentMethod || "Cash",
            type: serverStatus === "Lunas" ? "Pelunasan Langsung" : "DP Awal"
          });
        }

        const batchStmts = [
          env.DB.prepare(
            `INSERT INTO orders (id, customerName, createdAt, items, totalCost, paidAmount, paymentStatus, paymentMethod, updatedAt, jenis, status, input, Paidhistory, pembulatan, Diskon)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            data.id, data.customerName, orderTime, JSON.stringify(data.items), totalBelanja, nominalBayar,
            serverStatus, data.paymentMethod || "Cash", orderTime, data.customerType || "Umum", "Antrean",
            kasirFromToken, JSON.stringify(payHistory), roundAmount, discount
          ),
          ...detailStmts
        ];

        if (nominalBayar > 0) {
          const paymentType = serverStatus === "Lunas" ? "Pelunasan Langsung" : "DP Awal";
          const payId = "PAY-" + crypto.randomUUID();
          batchStmts.push(
            env.DB.prepare(
              `INSERT INTO payments (id_payment, tanggal, id_order, nama_pelanggan, jumlah_bayar, metode_bayar, jenis_pembayaran)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            ).bind(payId, orderTime, data.id, data.customerName || "Umum", nominalBayar, data.paymentMethod || "Cash", paymentType)
          );
        }

        await env.DB.batch(batchStmts);
        return Response.json({ success: true, totalCost: totalBelanja, paymentStatus: serverStatus }, { headers: corsHeaders });
      }

      // 6. UPDATE PAYMENT STATUS (Validasi sisa tagihan dari order_details di server, UUID, batch)
      if (url.pathname === "/api/updatePaymentStatusFromApp" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_ALL_OPERATIONAL)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const { id, method, addPaidAmount, payDateStr } = parsed.data;

        const addAmount = Number(addPaidAmount || 0);
        if (!id || !Number.isFinite(addAmount) || addAmount <= 0) {
          return Response.json({ success: false, message: "ID order atau nominal pelunasan tidak valid." }, { status: 400, headers: corsHeaders });
        }

        const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
        if (!order) {
          return Response.json({ success: false, message: "Order tidak ditemukan." }, { status: 404, headers: corsHeaders });
        }

        // Hitung ulang total dari order_details
        const detSumRow = await env.DB.prepare(
          "SELECT COALESCE(SUM(subtotal), 0) AS totalSub FROM order_details WHERE id_order = ?"
        ).bind(id).first();
        const serverSubtotal = Number(detSumRow ? detSumRow.totalSub : 0);
        const serverTotal = serverSubtotal > 0
          ? Math.max(0, serverSubtotal - Number(order.Diskon || 0) + Number(order.pembulatan || 0))
          : Number(order.totalCost || 0);

        const currentPaid = Number(order.paidAmount || 0);
        const remaining = Math.max(0, serverTotal - currentPaid);

        if (addAmount > remaining) {
          return Response.json(
            { success: false, message: `Nominal pelunasan (Rp ${addAmount.toLocaleString("id-ID")}) melebihi sisa tagihan (Rp ${remaining.toLocaleString("id-ID")}).` },
            { status: 400, headers: corsHeaders }
          );
        }

        const newTotalPaid = currentPaid + addAmount;
        const newStatus = newTotalPaid >= serverTotal ? "Lunas" : "Belum Lunas";
        const nowFormatted = payDateStr || getWIBTimestamp();

        let payHistory = [];
        try { payHistory = JSON.parse(order.Paidhistory || "[]"); } catch (e) { payHistory = []; }
        payHistory.push({
          date: nowFormatted,
          amount: addAmount,
          method: method || "Cash",
          type: "Pelunasan Sisa"
        });

        const payId = "PAY-" + crypto.randomUUID();
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE orders SET totalCost = ?, paidAmount = ?, paymentStatus = ?, paymentMethod = ?, updatedAt = ?, Paidhistory = ? WHERE id = ?`
          ).bind(serverTotal, newTotalPaid, newStatus, method || "Cash", nowFormatted, JSON.stringify(payHistory), id),
          env.DB.prepare(
            `INSERT INTO payments (id_payment, tanggal, id_order, nama_pelanggan, jumlah_bayar, metode_bayar, jenis_pembayaran)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).bind(payId, nowFormatted, id, order.customerName || "Umum", addAmount, method || "Cash", "Pelunasan Sisa")
        ]);

        return Response.json({ success: true, totalPaid: newTotalPaid, status: newStatus }, { headers: corsHeaders });
      }

      // 7. DELETE ORDER (Atomik via env.DB.batch, hanya admin/owner/supervisor)
      if (url.pathname === "/api/deleteOrderFromApp" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_MANAGE_FINANCE)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const { id } = parsed.data;
        if (!id) return Response.json({ success: false, message: "ID order wajib diisi." }, { status: 400, headers: corsHeaders });

        const ord = await env.DB.prepare("SELECT customerName, totalCost FROM orders WHERE id = ?").bind(id).first();
        if (!ord) return Response.json({ success: false, message: "Order tidak ditemukan." }, { status: 404, headers: corsHeaders });
        await logAudit(authUser.username, "ORDER_DELETE", id, `pelanggan=${ord.customerName}, total=${ord.totalCost}`);

        await env.DB.batch([
          env.DB.prepare("DELETE FROM orders WHERE id = ?").bind(id),
          env.DB.prepare("DELETE FROM order_details WHERE id_order = ?").bind(id),
          env.DB.prepare("DELETE FROM payments WHERE id_order = ?").bind(id)
        ]);
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // 8. SAVE SHOP SETTINGS
      if (url.pathname === "/api/saveShopSettings" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_MANAGE_FINANCE)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const { shopName, address, phone, logoUrl, printerWidth, receiptFooter, appTitle, faviconUrl } = parsed.data;
        // Hanya izinkan URL http/https (kosong = pakai default)
        for (const u of [logoUrl, faviconUrl]) {
          if (u && !/^https?:\/\//i.test(String(u))) {
            return Response.json({ success: false, message: "Link logo/favicon harus diawali http:// atau https://" }, { status: 400, headers: corsHeaders });
          }
        }
        const batch = [
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('shopName', ?)").bind(shopName || ""),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('address', ?)").bind(address || ""),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('phone', ?)").bind(phone || ""),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('logoUrl', ?)").bind(logoUrl || ""),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('printerWidth', ?)").bind(printerWidth || "80mm"),
          env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('receiptFooter', ?)").bind(receiptFooter !== undefined ? receiptFooter : DEFAULT_FOOTER)
        ];
        // Hanya disimpan kalau dikirim, supaya versi lama tidak menghapus nilai ini
        if (appTitle !== undefined) batch.push(env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('appTitle', ?)").bind(String(appTitle || "")));
        if (faviconUrl !== undefined) batch.push(env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('faviconUrl', ?)").bind(String(faviconUrl || "")));
        await env.DB.batch(batch);
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // 9. EXPENSE
      if (url.pathname === "/api/saveExpenseFromApp" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_ALL_OPERATIONAL)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const data = parsed.data;

        const existing = await env.DB.prepare("SELECT id FROM expenses WHERE id = ?").bind(data.id).first();
        if (existing && !requireRole(authUser, ROLES_MANAGE_FINANCE)) {
          return forbidden("Hanya Admin, Owner, atau Supervisor yang dapat mengedit pengeluaran.");
        }

        const expenseTime = data.createdAt || getWIBTimestamp();
        if (existing) {
          // Edit: pembuat asli tetap, tidak diganti
          await env.DB.prepare(
            "UPDATE expenses SET description = ?, cost = ?, createdAt = ? WHERE id = ?"
          ).bind(data.description, Number(data.cost || 0), expenseTime, data.id).run();
        } else {
          // Pengeluaran baru: catat siapa yang memasukkan
          await env.DB.prepare(
            "INSERT INTO expenses (id, description, cost, createdAt, createdBy) VALUES (?, ?, ?, ?, ?)"
          ).bind(data.id, data.description, Number(data.cost || 0), expenseTime, authUser.username).run();
        }
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/deleteExpenseFromApp" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_MANAGE_FINANCE)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const { id } = parsed.data;
        const exp = await env.DB.prepare("SELECT description, cost FROM expenses WHERE id = ?").bind(id).first();
        if (exp) await logAudit(authUser.username, "EXPENSE_DELETE", id, `${exp.description}, biaya=${exp.cost}`);
        await env.DB.prepare("DELETE FROM expenses WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // 10. MASTER PRODUK & PELANGGAN (admin, owner)
      if (url.pathname === "/api/saveProductData" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_MANAGE_MASTER)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const data = parsed.data;
        await env.DB.prepare(
          "INSERT OR REPLACE INTO products (id, name, category, price, resellerPrice, calculationMethod) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(data.id, data.name, data.category || "Umum", data.price, data.priceReseller, data.calculationMethod).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/deleteProductData" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_MANAGE_MASTER)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const { id } = parsed.data;
        await env.DB.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/saveCustomerData" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_MANAGE_MASTER)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const data = parsed.data;
        await env.DB.prepare(
          "INSERT OR REPLACE INTO customers (id, name, phone, type) VALUES (?, ?, ?, ?)"
        ).bind(data.id, data.name, data.phone, data.type).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/deleteCustomerData" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_MANAGE_MASTER)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const { id } = parsed.data;
        await env.DB.prepare("DELETE FROM customers WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // 11. MASTER USER (KHUSUS ADMIN)
      if (url.pathname === "/api/saveUserData" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_ADMIN_ONLY)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const data = parsed.data;

        const username = String(data.username || "").trim();
        const role = String(data.role || "").trim().toLowerCase();
        const password = String(data.password || "");
        const reqId = String(data.id || "").trim();

        if (username.length < 3) return Response.json({ success: false, message: "Username minimal 3 karakter." }, { status: 400, headers: corsHeaders });
        if (!ALLOWED_ROLES.includes(role)) return Response.json({ success: false, message: "Role tidak valid." }, { status: 400, headers: corsHeaders });

        // Username tidak boleh sama dengan user lain (tanpa memandang huruf besar/kecil)
        const dup = await env.DB.prepare(
          "SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?"
        ).bind(username, reqId || "-").first();
        if (dup) return Response.json({ success: false, message: "Username sudah dipakai akun lain." }, { status: 409, headers: corsHeaders });

        if (!reqId) {
          // Pembuatan user baru: ID dibuat server, bukan dari client
          if (password.trim() === "") return Response.json({ success: false, message: "Password wajib diisi untuk user baru." }, { status: 400, headers: corsHeaders });
          const newId = "USR-" + crypto.randomUUID().slice(0, 8);
          const passwordHash = await hashPassword(password);
          await env.DB.prepare(
            "INSERT INTO users (id, username, password, role, createdAt) VALUES (?, ?, ?, ?, ?)"
          ).bind(newId, username, passwordHash, role, getWIBTimestamp()).run();
          await logAudit(authUser.username, "USER_CREATE", newId, `username=${username}, role=${role}`);
          return Response.json({ success: true, id: newId }, { headers: corsHeaders });
        }

        // Edit user yang sudah ada: harus ada di database (tidak boleh "menciptakan" lewat ID)
        const existing = await env.DB.prepare("SELECT id, role FROM users WHERE id = ?").bind(reqId).first();
        if (!existing) return Response.json({ success: false, message: "User tidak ditemukan." }, { status: 404, headers: corsHeaders });

        // Admin tidak boleh menurunkan role akunnya sendiri (mencegah terkunci dari sistem)
        if (reqId === authUser.id && role !== "admin") {
          return Response.json({ success: false, message: "Tidak bisa menurunkan role akun sendiri." }, { status: 400, headers: corsHeaders });
        }

        if (password.trim() !== "") {
          const passwordHash = await hashPassword(password);
          await env.DB.prepare("UPDATE users SET username = ?, role = ?, password = ? WHERE id = ?")
            .bind(username, role, passwordHash, reqId).run();
        } else {
          await env.DB.prepare("UPDATE users SET username = ?, role = ? WHERE id = ?")
            .bind(username, role, reqId).run();
        }
        await logAudit(authUser.username, "USER_UPDATE", reqId, `username=${username}, role=${role}, ganti_password=${password.trim() !== ""}`);
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      if (url.pathname === "/api/deleteUserData" && request.method === "POST") {
        if (!requireRole(authUser, ROLES_ADMIN_ONLY)) return forbidden();
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;
        const { id } = parsed.data;
        if (id === authUser.id) return Response.json({ success: false, message: "Tidak bisa menghapus akun sendiri." }, { status: 400, headers: corsHeaders });
        const target = await env.DB.prepare("SELECT username, role FROM users WHERE id = ?").bind(id).first();
        if (target) await logAudit(authUser.username, "USER_DELETE", id, `username=${target.username}, role=${target.role}`);
        await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: corsHeaders });
      }

      // ==================== LOG AKTIVITAS (ADMIN) ====================
      if (url.pathname === "/api/getAuditLog" && request.method === "GET") {
        if (!requireRole(authUser, ROLES_ADMIN_ONLY)) return forbidden();
        const limitParam = parseInt(url.searchParams.get("limit") || "200", 10);
        const limit = Math.min(Math.max(Number.isFinite(limitParam) ? limitParam : 200, 1), 500);
        const { results } = await env.DB.prepare(
          "SELECT id, actor, action, targetId, detail, createdAt FROM audit_log ORDER BY id DESC LIMIT ?"
        ).bind(limit).all();
        return Response.json({ logs: results || [] }, { headers: corsHeaders });
      }

      return new Response("Not Found", { status: 404, headers: corsHeaders });
    } catch (e) {
      console.error("Worker error:", e);
      return Response.json(
        { success: false, message: "Terjadi kesalahan pada server. Silakan coba lagi." },
        { status: 500, headers: corsHeaders }
      );
    }
  }
};

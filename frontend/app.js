const API_BASE = "https://test-aplikasi-2027.fafaritrit.workers.dev/api";

// ==================== SECURITY HELPERS (TAHAP 2 & 3) ====================
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function apiFetch(endpoint, options = {}) {
  const token = localStorage.getItem('authToken') || '';
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  if (res.status === 401 && endpoint !== '/checkLogin') {
    localStorage.removeItem('authToken');
    localStorage.removeItem('currentUser');
    alert('Sesi Anda telah berakhir. Silakan login kembali.');
    if (typeof renderAppView === 'function') renderAppView();
    throw new Error('Unauthorized');
  }
  return res;
}


const DEFAULT_RECEIPT_FOOTER = `BNI : 4030560332
Mandiri : 1780002169163
a/n CV. MULTIMEDIA TRIWIRA PROMOSINDO
Proses Order Setelah Pembayaran
Terima Kasih Atas Kunjungan Anda`;

let masterProducts = []; 
let masterCustomers = [];
let masterCategories = [];
let currentItemsCount = 0;
let shopInfo = {
  shopName: "TEST APLIKASI 2027",
  address: "Gresik",
  phone: "-",
  logoUrl: "",
  printerWidth: "80mm",
  receiptFooter: DEFAULT_RECEIPT_FOOTER
};
let cachedReportData = { orders: [], expenses: [], cashFlowList: [], rawOrderDetails: [] };
let selectedOrderForEdit = null;

function canManageExpensesAndNotes(role) {
  const r = (role || '').toLowerCase();
  return r === 'admin' || r === 'owner' || r === 'supervisor' || r === 'spv';
}

function isAdminRole(role) {
  return (role || '').toLowerCase() === 'admin';
}

function showLoading(msg = "Memproses Data...") {
  const txt = document.getElementById('loadingText');
  const overlay = document.getElementById('loadingOverlay');
  if (txt) txt.innerText = msg;
  if (overlay) overlay.classList.remove('d-none');
}

function hideLoading() {
  const overlay = document.getElementById('loadingOverlay');
  if (overlay) overlay.classList.add('d-none');
}

function renderAppView() {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  
  document.getElementById('view-login').classList.add('d-none');
  document.getElementById('view-produksi').classList.add('d-none');
  document.getElementById('view-main').classList.add('d-none');

  if (!currentUser.username) {
    document.getElementById('view-login').classList.remove('d-none');
    return;
  }

  const role = (currentUser.role || '').toLowerCase();

  if (role === 'operator') {
    document.getElementById('view-produksi').classList.remove('d-none');
    document.getElementById('operatorNameText').innerText = "Operator: " + currentUser.username;
    loadProductionData();
    return;
  }

  document.getElementById('view-main').classList.remove('d-none');
  document.getElementById('btnLogoutNav').innerText = `Keluar (${currentUser.username} - ${currentUser.role})`;

  const navMaster = document.getElementById('navItemMaster');
  const navSettings = document.getElementById('navItemSettings');
  const subNavUser = document.getElementById('subNavUserItem');

  if (navMaster) navMaster.classList.remove('d-none');
  if (navSettings) navSettings.classList.remove('d-none');
  if (subNavUser) subNavUser.classList.remove('d-none');

  const navLog = document.getElementById('navItemLog');
  if (navLog) navLog.classList.toggle('d-none', !isAdminRole(role));

  if (role === 'kasir') {
    if (navMaster) navMaster.classList.add('d-none');
    if (navSettings) navSettings.classList.add('d-none');
  } else if (!isAdminRole(role)) {
    // Hanya admin yang dapat mengelola akun user/karyawan; owner & supervisor tidak melihat tab Master Karyawan
    if (subNavUser) subNavUser.classList.add('d-none');
  }

  const dInput = document.getElementById('orderDate');
  const expInput = document.getElementById('expDate');
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  const isoString = now.toISOString().slice(0, 16);
  
  if (dInput) dInput.value = isoString;
  if (expInput) expInput.value = isoString;

  loadMasterDataAwal();
  loadReport();

  apiFetch('/getShopSettings')
    .then(res => res.json())
    .then(settings => {
      if (settings && settings.shopName) {
        shopInfo = {
          shopName: settings.shopName || "TEST APLIKASI 2027",
          address: settings.address || "Gresik",
          phone: settings.phone || "-",
          logoUrl: settings.logoUrl || "",
          printerWidth: settings.printerWidth || "80mm",
          receiptFooter: settings.receiptFooter !== undefined ? settings.receiptFooter : DEFAULT_RECEIPT_FOOTER
        };
        if (document.getElementById('navBrandTitle')) document.getElementById('navBrandTitle').innerText = shopInfo.shopName;
        if (document.getElementById('setShopName')) document.getElementById('setShopName').value = shopInfo.shopName || '';
        if (document.getElementById('setAddress')) document.getElementById('setAddress').value = shopInfo.address || '';
        if (document.getElementById('setPhone')) document.getElementById('setPhone').value = shopInfo.phone || '';
        if (document.getElementById('setLogoUrl')) document.getElementById('setLogoUrl').value = shopInfo.logoUrl || '';
        if (document.getElementById('setPrinterWidth')) document.getElementById('setPrinterWidth').value = shopInfo.printerWidth || '80mm';
        if (document.getElementById('setReceiptFooter')) document.getElementById('setReceiptFooter').value = shopInfo.receiptFooter || '';
        if (document.getElementById('setAppTitle')) document.getElementById('setAppTitle').value = settings.appTitle || '';
        if (document.getElementById('setFaviconUrl')) document.getElementById('setFaviconUrl').value = settings.faviconUrl || '';
        applyBranding(settings);
        applyPrinterWidthUI(shopInfo.printerWidth);
      }
      updateTotalCalculations();
    }).catch(err => console.error("Error shop settings:", err));
}

function applyPrinterWidthUI(width) {
  const is58 = width === '58mm';
  const badge = document.getElementById('badgePrinterSize');
  const preview = document.getElementById('liveReceiptView');
  if (badge) badge.innerText = is58 ? '58mm' : '80mm';
  if (preview) {
    if (is58) preview.classList.add('preview-58mm');
    else preview.classList.remove('preview-58mm');
  }
}

window.onload = function() {
  renderAppView();
};

function handleLoginApp(e) {
  e.preventDefault();
  const u = document.getElementById('loginUsername').value;
  const p = document.getElementById('loginPassword').value;
  const alertBox = document.getElementById('loginAlert');

  alertBox.classList.add('d-none');
  showLoading("Verifikasi Akun...");

  apiFetch('/checkLogin', {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: u, password: p })
  })
  .then(res => res.json())
  .then(res => {
    hideLoading();
    if (res.success) {
      localStorage.setItem('currentUser', JSON.stringify(res.user));
      if (res.token) localStorage.setItem('authToken', res.token);
      document.getElementById('loginUsername').value = '';
      document.getElementById('loginPassword').value = '';
      renderAppView();
    } else {
      alertBox.innerText = res.message || "Username/Password salah!";
      alertBox.classList.remove('d-none');
    }
  })
  .catch(() => {
    hideLoading();
    alertBox.innerText = "Gagal terhubung ke server Worker!";
    alertBox.classList.remove('d-none');
  });
}

function logoutApp() {
  showLoading("Keluar Aplikasi...");
  localStorage.removeItem('currentUser');
  localStorage.removeItem('authToken');
  setTimeout(() => {
    hideLoading();
    renderAppView();
  }, 300);
}

function loadMasterDataAwal() {
  apiFetch('/getMasterData')
    .then(res => res.json())
    .then(res => {
      if (res) {
        masterProducts = res.products || [];
        masterCustomers = res.customers || [];
        masterCategories = res.categories || ['Outdoor', 'Indoor', 'Merchandise', 'A3+', 'Custom', 'Paket', 'Jasa', 'Lain lain'];
        
        let dlHtml = '<option value="➕ [CUSTOM ITEM / NOTA PROJECT]"></option>';
        masterProducts.forEach(p => { dlHtml += `<option value="${escapeHtml(p.name)}"></option>`; });
        document.getElementById('productListDatalist').innerHTML = dlHtml;

        let dlCustHtml = '';
        masterCustomers.forEach(c => { dlCustHtml += `<option value="${escapeHtml(c.name)}">${c.type === 'Reseller' ? '⭐ Reseller' : 'Umum'}</option>`; });
        document.getElementById('customerListDatalist').innerHTML = dlCustHtml;

        let catOptionsHtml = '';
        masterCategories.forEach(cat => { catOptionsHtml += `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`; });
        const elCat = document.getElementById('pCategory');
        if (elCat) elCat.innerHTML = catOptionsHtml;

        document.getElementById('itemsContainer').innerHTML = '';
        currentItemsCount = 0;
        addItemRow();
      }
    });
}

function checkAutoReseller(val) {
  if (!val) return;
  const matchedCust = masterCustomers.find(c => c.name.toLowerCase() === val.trim().toLowerCase());
  if (matchedCust) {
    if (matchedCust.type === 'Reseller') document.getElementById('typeReseller').checked = true;
    else document.getElementById('typeUmum').checked = true;
  }
}

function switchTab(tabId, element) {
  document.querySelectorAll('.tab-content-area').forEach(t => t.classList.add('d-none'));
  document.querySelectorAll('.nav-link').forEach(n => n.classList.remove('active'));
  document.getElementById(tabId).classList.remove('d-none');
  element.classList.add('active');
}

function switchSubMaster(subId) {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (subId === 'sub-user' && !isAdminRole(currentUser.role)) {
    return alert("Akses Ditolak! Hanya role Admin yang dapat mengelola akun user.");
  }
  document.querySelectorAll('.sub-master-content').forEach(s => s.classList.add('d-none'));
  document.querySelectorAll('.sub-nav .nav-link').forEach(n => n.classList.remove('active'));
  document.getElementById(subId).classList.remove('d-none');
  if (subId === 'sub-produk') document.getElementById('btn-sub-prod').classList.add('active');
  if (subId === 'sub-user') document.getElementById('btn-sub-user').classList.add('active');
  if (subId === 'sub-pelanggan') document.getElementById('btn-sub-cust').classList.add('active');
}

function switchSubLaporan(subId) {
  document.querySelectorAll('.sub-laporan-content').forEach(s => s.classList.add('d-none'));
  document.querySelectorAll('#laporan-tab .sub-nav .nav-link').forEach(n => n.classList.remove('active'));
  document.getElementById(subId).classList.remove('d-none');
  if (subId === 'sub-rep-omset') document.getElementById('btn-sub-rep-omset').classList.add('active');
  if (subId === 'sub-rep-kas') document.getElementById('btn-sub-rep-kas').classList.add('active');
  if (subId === 'sub-rep-tx') { document.getElementById('btn-sub-rep-tx').classList.add('active'); renderFilteredTransactionsTab(); }
  if (subId === 'sub-rep-prod') { document.getElementById('btn-sub-rep-prod').classList.add('active'); renderProductSalesReportTab(); }
  if (subId === 'sub-rep-monthly') {
    document.getElementById('btn-sub-rep-monthly').classList.add('active');
    toggleMonthlyYearlyMode();
  }
}

function addItemRow() {
  currentItemsCount++;
  const container = document.getElementById('itemsContainer');
  const row = document.createElement('div');
  row.className = 'row g-2 mb-2 p-2 border rounded align-items-end bg-light item-row';
  row.id = `row-${currentItemsCount}`;

  row.innerHTML = `
    <div class="col-md-3">
      <label class="small text-muted">Layanan (Ketik/Pilih)</label>
      <input type="text" list="productListDatalist" class="form-control form-control-sm inp-product-name" placeholder="Ketik atau pilih..." oninput="toggleFields(${currentItemsCount})" required>
    </div>
    <div class="col div-custom-name d-none"><label class="small text-muted">Nama Pekerjaan Custom</label><input type="text" class="form-control form-control-sm inp-customname" placeholder="Pekerjaan Custom" oninput="updateTotalCalculations()"></div>
    <div class="col div-filename"><label class="small text-muted">Nama File / Spec</label><input type="text" class="form-control form-control-sm inp-filename" placeholder="nama_file.pdf" oninput="updateTotalCalculations()"></div>
    <div class="col div-custom-price d-none"><label class="small text-muted">Harga Custom (Rp)</label><input type="number" class="form-control form-control-sm inp-customprice" value="0" oninput="updateTotalCalculations()"></div>
    <div class="col div-dimensi d-none"><label class="small text-muted">P (m)</label><input type="number" step="0.01" class="form-control form-control-sm inp-width" value="1" oninput="updateTotalCalculations()"></div>
    <div class="col div-dimensi d-none"><label class="small text-muted">L (m)</label><input type="number" step="0.01" class="form-control form-control-sm inp-height" value="1" oninput="updateTotalCalculations()"></div>
    <div class="col-qty-box"><label class="small text-muted">Qty</label><input type="number" class="form-control form-control-sm inp-qty" value="1" min="1" oninput="updateTotalCalculations()"></div>
    <div class="col-auto text-center ps-0"><button type="button" class="btn btn-outline-danger btn-sm" onclick="removeItemRow(${currentItemsCount})">Hapus</button></div>
  `;
  container.appendChild(row);
}

function removeItemRow(id) {
  if (document.querySelectorAll('.item-row').length > 1) {
    document.getElementById(`row-${id}`).remove();
    updateTotalCalculations();
  }
}

function toggleFields(id) {
  const row = document.getElementById(`row-${id}`);
  const valInput = (row.querySelector('.inp-product-name').value || '').trim();
  
  const matchedProd = masterProducts.find(p => p.name.toLowerCase() === valInput.toLowerCase());
  const method = matchedProd ? (matchedProd.calculationMethod || 'satuan').toLowerCase() : 'satuan';
  const isDimensi = method === 'dimensi' || method.includes('meter') || method.includes('dimensi');
  
  if (valInput.includes('CUSTOM')) {
    row.querySelector('.div-custom-name').classList.remove('d-none');
    row.querySelector('.div-custom-price').classList.remove('d-none');
    row.querySelectorAll('.div-dimensi').forEach(d => d.classList.add('d-none'));
  } else {
    row.querySelector('.div-custom-name').classList.add('d-none');
    row.querySelector('.div-custom-price').classList.add('d-none');
    row.querySelectorAll('.div-dimensi').forEach(d => isDimensi ? d.classList.remove('d-none') : d.classList.add('d-none'));
  }
  
  updateTotalCalculations();
}

function calculateCosts() {
  let subtotalAll = 0;
  const itemsData = [];
  const isReseller = document.getElementById('typeReseller') ? document.getElementById('typeReseller').checked : false;

  document.querySelectorAll('.item-row').forEach(row => {
    const valInput = (row.querySelector('.inp-product-name').value || '').trim();
    if (!valInput) return;

    const qty = parseInt(row.querySelector('.inp-qty').value) || 0;
    const fileName = row.querySelector('.inp-filename').value || '-';
    
    let subTotal = 0, desc = '', itemTitle = '', itemCategory = 'Umum';
    let p = 0, l = 0, priceUsed = 0;

    const matchedProd = masterProducts.find(p => p.name.toLowerCase() === valInput.toLowerCase());

    if (valInput.includes('CUSTOM') || !matchedProd) {
      itemTitle = row.querySelector('.inp-customname').value || valInput;
      const priceCustom = parseFloat(row.querySelector('.inp-customprice').value) || 0;
      subTotal = priceCustom * qty;
      priceUsed = priceCustom;
      desc = `${qty} unit (Custom)`;
      itemCategory = 'Custom';
    } else {
      itemTitle = matchedProd.name;
      itemCategory = matchedProd.category || 'Umum';
      const method = matchedProd.calculationMethod.toLowerCase();
      
      const priceNormal = matchedProd.price || 0;
      const priceReseller = matchedProd.priceReseller || priceNormal;
      priceUsed = isReseller ? priceReseller : priceNormal;

      if (method === 'dimensi' || method.includes('meter')) {
        p = parseFloat(row.querySelector('.inp-width').value) || 0;
        l = parseFloat(row.querySelector('.inp-height').value) || 0;
        subTotal = p * l * priceUsed * qty;
        desc = `${p}x${l} m @${qty}pcs`;
      } else {
        subTotal = qty * priceUsed;
        desc = `${qty} unit`;
      }
    }

    subtotalAll += subTotal;

    itemsData.push({ 
      name: itemTitle, 
      category: itemCategory, 
      fileName: fileName, 
      desc: desc, 
      qty: qty,
      panjang: p,
      lebar: l,
      price: priceUsed,
      subTotal: subTotal 
    });
  });

  let discount = parseFloat(document.getElementById('discountAmount') ? document.getElementById('discountAmount').value : 0) || 0;
  let totalAfterDiscount = subtotalAll - discount;
  if (totalAfterDiscount < 0) totalAfterDiscount = 0;

  let roundAmount = parseFloat(document.getElementById('manualRoundingAmount') ? document.getElementById('manualRoundingAmount').value : 0) || 0;
  let grandTotal = totalAfterDiscount + roundAmount;
  if (grandTotal < 0) grandTotal = 0;

  return { subtotalAll, discount, roundAmount, grandTotal, itemsData };
}

function updateTotalCalculations() {
  const { subtotalAll, discount, roundAmount, grandTotal, itemsData } = calculateCosts();
  if (document.getElementById('textTotalCost')) document.getElementById('textTotalCost').innerText = "Rp " + grandTotal.toLocaleString('id-ID');
  
  buildReceiptHtml(
    subtotalAll, discount, grandTotal, itemsData, 
    (document.getElementById('customerName') ? document.getElementById('customerName').value : '') || 'Pelanggan', 
    (document.getElementById('paymentMethod') ? document.getElementById('paymentMethod').value : 'Cash'), 
    parseFloat(document.getElementById('paidAmount') ? document.getElementById('paidAmount').value : 0) || 0, 
    "P-PREVIEW", new Date().toLocaleDateString('id-ID'), roundAmount
  );
  
  hitungKembalian();
}

function hitungKembalian() {
  const total = calculateCosts().grandTotal;
  const paid = parseFloat(document.getElementById('paidAmount') ? document.getElementById('paidAmount').value : 0) || 0;
  const diff = paid - total;
  if (document.getElementById('textChange')) document.getElementById('textChange').innerText = diff >= 0 ? "Kembalian: Rp " + diff.toLocaleString('id-ID') : "Sisa DP: Rp " + Math.abs(diff).toLocaleString('id-ID');
}

function buildReceiptHtml(subtotal, discount, total, items, cName, pMethod, paid, notaId, dateStr, roundAmount = 0) {
  const is58 = (shopInfo.printerWidth || '80mm') === '58mm';
  const titleSize = is58 ? '16px' : '21px';
  const addrSize = is58 ? '13px' : '19px';
  const metaSize = is58 ? '12px' : '16px';
  const itemSize = is58 ? '12px' : '16px';
  const subItemSize = is58 ? '11px' : '14px';
  const itemMaxW = is58 ? '26mm' : '38mm';
  const totalSize = is58 ? '13px' : '17px';
  const footerSize = is58 ? '11.5px' : '16px';

  let rowsHtml = '';
  items.forEach(i => {
    if (i.name.toUpperCase().includes('PEMBULATAN')) return;
    let fileTampil = (i.fileName && i.fileName !== '-') ? i.fileName : i.desc;
    rowsHtml += `
      <div style="display:flex; justify-content:space-between; font-weight:700; font-size:${itemSize}; color:#000; margin-top:3px;">
        <span style="word-break: break-word; max-width: ${itemMaxW}; text-align: left;">${escapeHtml(i.name)}</span>
        <span style="white-space: nowrap; text-align: right;">Rp ${(i.subTotal || 0).toLocaleString('id-ID')}</span>
      </div>
      <div style="font-size:${subItemSize}; font-weight:500; color:#000; margin-bottom:2px; text-align: left;">↳ ${escapeHtml(fileTampil)}</div>
    `;
  });

  const change = paid - total;
  let discountHtml = discount > 0 ? `<div style="display:flex; justify-content:space-between; font-size:${subItemSize}; color:#000;"><span>DISKON:</span><span>- Rp ${discount.toLocaleString('id-ID')}</span></div>` : '';
  let roundingHtml = roundAmount !== 0 ? `<div style="display:flex; justify-content:space-between; font-size:${subItemSize}; color:#000;"><span>PEMBULATAN:</span><span>${roundAmount > 0 ? '+':'-'} Rp ${Math.abs(roundAmount).toLocaleString('id-ID')}</span></div>` : '';
  const lineDivider = `<div style="border-bottom: 1px dashed #000; margin: 3px 0;"></div>`;

  let logoHtml = shopInfo.logoUrl ? `<img src="${escapeHtml(shopInfo.logoUrl)}" class="receipt-logo" alt="Logo">` : '';

  const sisaBayar = total - paid;
  const isLunas = sisaBayar <= 0;
  const wmText = isLunas ? 'LUNAS' : 'BELUM LUNAS';
  const wmClass = isLunas ? 'lunas' : 'belum';
  const wmHtml = `<div class="receipt-watermark ${wmClass}" style="${is58 ? 'font-size:17px;' : ''}">${wmText}</div>`;

  const footerRaw = (shopInfo.receiptFooter !== undefined && shopInfo.receiptFooter !== null) ? shopInfo.receiptFooter : DEFAULT_RECEIPT_FOOTER;
  const footerLines = String(footerRaw).split('\n').filter(line => line.trim() !== '');
  const footerHtml = footerLines.map(line => `<div>${escapeHtml(line)}</div>`).join('');

  const structure = `
    <div class="receipt-wrap" style="width: 100%; margin: 0 auto; font-family: Arial, Helvetica, sans-serif; color: #000; padding: 0;">
      <div style="text-align:center;">
        ${logoHtml}
        <div class="receipt-title" style="font-weight:900; font-size:${titleSize}; text-transform: uppercase; color:#000;">${escapeHtml(shopInfo.shopName)}</div>
        <div style="font-size:${addrSize}; line-height: 1.2; color:#000; margin-top:1px;">${escapeHtml(shopInfo.address)}</div>
        <div style="font-size:${addrSize}; color:#000;">Telp: ${escapeHtml(shopInfo.phone)}</div>
      </div>
      
      ${lineDivider}
      
      <div style="font-size:${metaSize}; color:#000; line-height: 1.3;">
        <div style="display:flex; justify-content:space-between;">
          <span>Tanggal:</span>
          <span>${escapeHtml(dateStr)}</span>
        </div>
        <div style="display:flex; justify-content:space-between; word-break: break-all;">
          <span>No. Nota/Pesan:</span>
          <span style="font-weight:700;">${escapeHtml(notaId)}</span>
        </div>
        <div style="display:flex; justify-content:space-between;">
          <span>Pelanggan:</span>
          <span style="font-weight:700;">${escapeHtml(cName)}</span>
        </div>
      </div>
      
      ${lineDivider}
      
      <div class="receipt-items-wrap">
        ${wmHtml}
        ${rowsHtml}
      </div>
      
      ${lineDivider}
      
      ${discountHtml}
      ${roundingHtml}
      
      <div style="display:flex; justify-content:space-between; font-weight:700; font-size:${totalSize}; color:#000; margin-top:1px;">
        <span>TOTAL:</span>
        <span>Rp ${total.toLocaleString('id-ID')}</span>
      </div>
      <div style="display:flex; justify-content:space-between; font-size:${metaSize}; color:#000;">
        <span>BAYAR (${escapeHtml(pMethod)}):</span>
        <span>Rp ${paid.toLocaleString('id-ID')}</span>
      </div>
      <div style="display:flex; justify-content:space-between; font-weight:700; font-size:${metaSize}; color:#000;">
        <span>${change >= 0 ? 'KEMBALI:' : 'SISA:'}</span>
        <span>Rp ${Math.abs(change).toLocaleString('id-ID')}</span>
      </div>

      ${lineDivider}
      
      <div style="text-align:center; font-size:${footerSize}; margin-top:3px; margin-bottom: 4px; color:#000;">
        ${footerHtml}
      </div>
    </div>
  `;

  if (document.getElementById('liveReceiptView')) document.getElementById('liveReceiptView').innerHTML = structure;
  if (document.getElementById('thermalReceiptArea')) document.getElementById('thermalReceiptArea').innerHTML = structure;
}

function triggerThermalPrint() {
  const is58 = (shopInfo.printerWidth || '80mm') === '58mm';
  document.body.classList.remove('print-mode-pdf');
  document.body.classList.add('print-mode-thermal');
  if (is58) document.body.classList.add('paper-58mm');
  else document.body.classList.remove('paper-58mm');

  setTimeout(() => {
    window.print();
    document.body.classList.remove('print-mode-thermal');
    document.body.classList.remove('paper-58mm');
  }, 150);
}

function prosesTransaksi(harusCetak) {
  const cName = document.getElementById('customerName').value;
  if (!cName) return alert("Nama Pemesan wajib diisi!");
  
  const { subtotalAll, grandTotal, itemsData, discount, roundAmount } = calculateCosts();
  if (itemsData.length === 0) return alert("Pilih minimal 1 item produk!");
  
  const paid = parseFloat(document.getElementById('paidAmount').value) || 0;
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  
  let dateInputVal = document.getElementById('orderDate').value;
  let finalDateStr = dateInputVal ? dateInputVal.replace('T', ' ') + ':00' : new Date().toISOString();

  const sendData = {
    id: "P-" + new Date().toISOString().replace(/[-:T.]/g, '').substring(0,14),
    customerName: cName,
    customerType: document.getElementById('typeReseller').checked ? "Reseller" : "Umum",
    createdAt: finalDateStr,
    items: itemsData,
    totalCost: grandTotal,
    paidAmount: paid,
    paymentStatus: paid >= grandTotal ? "Lunas" : "Belum Lunas",
    paymentMethod: document.getElementById('paymentMethod').value,
    kasirUser: currentUser.username || "Kasir",
    roundAmount: roundAmount,
    discount: discount
  };

  showLoading("Menyimpan Transaksi...");
  apiFetch('/saveOrderFromApp', {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sendData)
  })
  .then(res => res.json())
  .then(() => {
    hideLoading();
    if (harusCetak) {
      buildReceiptHtml(subtotalAll, discount, grandTotal, itemsData, cName, sendData.paymentMethod, paid, sendData.id, finalDateStr, roundAmount);
      triggerThermalPrint();
      setTimeout(() => resetFormAwal(), 300);
    } else {
      resetFormAwal();
    }
  });
}

function resetFormAwal() {
  document.getElementById('orderForm').reset();
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById('orderDate').value = now.toISOString().slice(0, 16);
  loadMasterDataAwal();
  alert("Transaksi Sukses Tercatat!");
}

/* FUNGSI PRODUKSI OPERATOR */
function loadProductionData() {
  showLoading("Memuat Antrean Produksi...");
  apiFetch('/getReportData')
    .then(res => res.json())
    .then(rep => {
      hideLoading();
      const container = document.getElementById('productionContainer');
      if (!container) return;
      
      let html = '';
      (rep.orders || []).forEach(o => {
        let itemsList = [];
        try { itemsList = typeof o.items === 'string' ? JSON.parse(o.items) : o.items; } catch(e) { itemsList = []; }

        let itemDetailsHtml = '';
        itemsList.forEach(i => {
          itemDetailsHtml += `<li class="list-group-item small"><strong>${escapeHtml(i.name)}</strong> (${escapeHtml(i.fileName || i.desc || '-')}) - Qty: ${i.qty || 1}</li>`;
        });

        html += `
          <div class="col-md-4">
            <div class="card shadow-sm border-start border-4 border-primary">
              <div class="card-body">
                <h6 class="fw-bold">${escapeHtml(o.id)} - ${escapeHtml(o.name)}</h6>
                <div class="small text-muted mb-2">Tanggal: ${escapeHtml(o.date)}</div>
                <ul class="list-group list-group-flush mb-2">${itemDetailsHtml}</ul>
                <span class="badge bg-info text-dark">Kasir: ${escapeHtml(o.kasir)}</span>
              </div>
            </div>
          </div>`;
      });

      container.innerHTML = html || '<div class="col-12 text-center text-muted">Belum ada antrean cetak saat ini.</div>';
    })
    .catch(() => hideLoading());
}

function setDefaultReportDates() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${day}`;

  const elStart = document.getElementById('filterStartDate');
  const elEnd = document.getElementById('filterEndDate');
  if (elStart && !elStart.value) elStart.value = todayStr;
  if (elEnd && !elEnd.value) elEnd.value = todayStr;

  const elKasStart = document.getElementById('kasStartDate');
  const elKasEnd = document.getElementById('kasEndDate');
  if (elKasStart && !elKasStart.value) elKasStart.value = todayStr;
  if (elKasEnd && !elKasEnd.value) elKasEnd.value = todayStr;

  const elTxStart = document.getElementById('txStartDate');
  const elTxEnd = document.getElementById('txEndDate');
  if (elTxStart && !elTxStart.value) elTxStart.value = todayStr;
  if (elTxEnd && !elTxEnd.value) elTxEnd.value = todayStr;
}

let reportFetchedAt = 0;
const REPORT_TTL_MS = 2 * 60 * 1000; // data laporan dianggap baru selama 2 menit

// Dipanggil setelah simpan/hapus: selalu ambil data terbaru dari server
function loadReport() {
  setDefaultReportDates();

  showLoading("Memuat Laporan...");
  apiFetch('/getReportData')
    .then(res => res.json())
    .then(rep => {
      hideLoading();
      if (rep && !rep.error) {
        cachedReportData = rep;
        reportFetchedAt = Date.now();
        renderReportFromCache();
      } else if (rep && rep.error) {
        alert("Error Database D1: " + rep.error);
      }
    })
    .catch(err => {
      hideLoading();
      console.error("Gagal memuat laporan:", err);
    });
}

// Dipanggil saat pindah tab: pakai data yang masih baru, tanpa unduh ulang
function openReportTab() {
  if (cachedReportData && Date.now() - reportFetchedAt < REPORT_TTL_MS) {
    renderReportFromCache();
    return;
  }
  loadReport();
}

function renderReportFromCache() {
  setDefaultReportDates();
  populateKasirFilterDropdown();
  populateCategoryFilterDropdown();
  populateYearlyFilterOptions();
  applyFilters();
  renderFilteredTransactionsTab();
  renderProductSalesReportTab();
  const mode = document.getElementById('reportPeriodMode')?.value || 'monthly';
  if (mode === 'yearly') renderYearlyReportTab();
  else renderMonthlyDailyReportTab();
}

function populateKasirFilterDropdown() {
  const kasirSet = new Set();
  (cachedReportData.orders || []).forEach(o => { if (o.kasir) kasirSet.add(o.kasir); });
  let options = '<option value="">Semua Kasir</option>';
  kasirSet.forEach(k => { options += `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`; });
  const el = document.getElementById('filterKasirSelect');
  if (el) el.innerHTML = options;
}

function applyFilters() {
  const searchVal = (document.getElementById('searchFilter') ? document.getElementById('searchFilter').value : '').toLowerCase();
  const searchItem = (document.getElementById('searchItemFilter') ? document.getElementById('searchItemFilter').value : '').toLowerCase();
  const startDate = document.getElementById('filterStartDate') ? document.getElementById('filterStartDate').value : '';
  const endDate = document.getElementById('filterEndDate') ? document.getElementById('filterEndDate').value : '';
  const selectedKasir = document.getElementById('filterKasirSelect') ? document.getElementById('filterKasirSelect').value : '';
  const selectedStatus = document.getElementById('filterStatusSelect') ? document.getElementById('filterStatusSelect').value : '';

  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  const canDeleteNota = canManageExpensesAndNotes(currentUser.role);

  let orderRows = '';
  let filteredTotalOmset = 0;
  let filteredTotalPiutang = 0;
  let filteredTotalExpense = 0;

  const filteredOrders = (cachedReportData.orders || []).filter(o => {
    const matchKeywords = o.id.toLowerCase().includes(searchVal) || o.name.toLowerCase().includes(searchVal);
    let oDateStr = o.date ? String(o.date).substring(0, 10) : '';
    let matchStart = startDate ? (oDateStr >= startDate) : true;
    let matchEnd = endDate ? (oDateStr <= endDate) : true;
    let matchKasir = selectedKasir ? (o.kasir === selectedKasir) : true;
    
    let oStatusClean = (o.status || '').toLowerCase();
    let matchStatus = true;
    if (selectedStatus === 'Lunas') matchStatus = (oStatusClean === 'lunas');
    if (selectedStatus === 'Belum Lunas') matchStatus = (oStatusClean !== 'lunas');

    let matchItem = (searchItem === '');
    if (searchItem !== '') {
      try {
        let itemsList = typeof o.items === 'string' ? JSON.parse(o.items) : o.items;
        if (Array.isArray(itemsList)) {
          itemsList.forEach(i => {
            if ((i.name || '').toLowerCase().includes(searchItem) || (i.fileName || '').toLowerCase().includes(searchItem)) matchItem = true;
          });
        }
      } catch(e) {
        if (String(o.items).toLowerCase().includes(searchItem)) matchItem = true;
      }
    }

    return matchKeywords && matchStart && matchEnd && matchKasir && matchStatus && matchItem;
  });

  filteredOrders.forEach(o => {
    let tot = parseFloat(o.total) || 0;
    let pd = parseFloat(o.paid) || 0;
    let sisaHutang = tot - pd;
    if (sisaHutang < 0) sisaHutang = 0;

    filteredTotalOmset += tot;
    filteredTotalPiutang += sisaHutang;

    let infoBadge = o.status === 'Lunas' 
      ? '<span class="badge bg-success">Lunas</span>' 
      : `<span class="badge bg-danger">DP: Rp ${pd.toLocaleString('id-ID')} | Sisa: Rp ${sisaHutang.toLocaleString('id-ID')}</span>`;
    
    let btnHapusHtml = canDeleteNota ? `<button class="btn btn-sm btn-outline-danger py-0" onclick="hapusNota('${o.id}')">Hapus</button>` : '';

    orderRows += `
      <tr>
        <td>${escapeHtml(o.id)}</td>
        <td><strong>${escapeHtml(o.name)}</strong></td>
        <td>${escapeHtml(o.date)}</td>
        <td class="fw-bold text-dark">Rp ${tot.toLocaleString('id-ID')}</td>
        <td><span class="badge bg-secondary">${escapeHtml(o.kasir || 'Kasir')}</span></td>
        <td>${infoBadge}</td>
        <td>
          <button class="btn btn-sm btn-info text-white py-0" onclick="lihatRincianModal('${o.id}')">👁️ Lihat</button>
          <button class="btn btn-sm btn-outline-primary py-0" onclick="cetakUlangNota('${o.id}')">Cetak</button>
          <button class="btn btn-sm btn-warning py-0" onclick="bukaModalEditPelunasan('${o.id}')">Pelunasan</button>
          ${btnHapusHtml}
        </td>
      </tr>`;
  });
  
  if (document.getElementById('reportTableBody')) document.getElementById('reportTableBody').innerHTML = orderRows || '<tr><td colspan="7" class="text-center text-muted">Tidak ada data terfilter</td></tr>';
  if (document.getElementById('repSales')) document.getElementById('repSales').innerText = "Rp " + filteredTotalOmset.toLocaleString('id-ID');
  if (document.getElementById('repPiutang')) document.getElementById('repPiutang').innerText = "Rp " + filteredTotalPiutang.toLocaleString('id-ID');

  const filteredExpenses = (cachedReportData.expenses || []).filter(e => {
    const eDateOnly = e.date ? String(e.date).substring(0, 10) : '';
    return (!startDate || eDateOnly >= startDate) && (!endDate || eDateOnly <= endDate);
  });

  filteredExpenses.forEach(e => { filteredTotalExpense += parseFloat(e.cost) || 0; });
  if (document.getElementById('repFilterExpense')) document.getElementById('repFilterExpense').innerText = "Rp " + filteredTotalExpense.toLocaleString('id-ID');

  const kasStart = document.getElementById('kasStartDate') ? document.getElementById('kasStartDate').value : '';
  const kasEnd = document.getElementById('kasEndDate') ? document.getElementById('kasEndDate').value : '';

  let totalFilteredCashIn = 0;
  let totalFilteredExpenses = 0;
  let kasCash = 0, kasTransfer = 0, kasQRIS = 0;
  let cfRows = '';

  (cachedReportData.cashFlowList || []).forEach(cf => {
    const cfDateOnly = cf.date ? String(cf.date).substring(0, 10) : '';
    const matchStart = kasStart ? (cfDateOnly >= kasStart) : true;
    const matchEnd = kasEnd ? (cfDateOnly <= kasEnd) : true;

    if (matchStart && matchEnd) {
      let amountVal = parseFloat(cf.amount) || 0;
      if (cf.type === 'Masuk') {
        totalFilteredCashIn += amountVal;
        if (cf.method === 'Cash') kasCash += amountVal;
        else if (cf.method === 'Transfer') kasTransfer += amountVal;
        else if (cf.method === 'QRIS') kasQRIS += amountVal;
      }
      if (cf.type === 'Keluar') {
        totalFilteredExpenses += amountVal;
      }

      let badg = cf.type === "Masuk" ? "badge bg-success" : "badge bg-danger";
      cfRows += `<tr><td>${escapeHtml(cf.date)}</td><td><span class="${badg}">${escapeHtml(cf.type)}</span></td><td><strong>${escapeHtml(cf.desc)}</strong></td><td><span class="badge bg-secondary">${escapeHtml(cf.method)}</span></td><td class="fw-bold ${cf.type === 'Masuk' ? 'text-success':'text-danger'}">Rp ${amountVal.toLocaleString('id-ID')}</td></tr>`;
    }
  });

  if (document.getElementById('repCashIn')) document.getElementById('repCashIn').innerText = "Rp " + totalFilteredCashIn.toLocaleString('id-ID');
  if (document.getElementById('repExpenses')) document.getElementById('repExpenses').innerText = "Rp " + totalFilteredExpenses.toLocaleString('id-ID');
  if (document.getElementById('repCashBalance')) document.getElementById('repCashBalance').innerText = "Rp " + (totalFilteredCashIn - totalFilteredExpenses).toLocaleString('id-ID');
  
  if (document.getElementById('repKasCash')) document.getElementById('repKasCash').innerText = "Rp " + kasCash.toLocaleString('id-ID');
  if (document.getElementById('repKasTransfer')) document.getElementById('repKasTransfer').innerText = "Rp " + kasTransfer.toLocaleString('id-ID');
  if (document.getElementById('repKasQRIS')) document.getElementById('repKasQRIS').innerText = "Rp " + kasQRIS.toLocaleString('id-ID');

  if (document.getElementById('cashFlowTableBody')) document.getElementById('cashFlowTableBody').innerHTML = cfRows || '<tr><td colspan="5" class="text-center text-muted py-3">Tidak ada jurnal arus kas.</td></tr>';
  renderExpenseList();
}

function lihatRincianModal(id) {
  const o = (cachedReportData.orders || []).find(item => item.id === id);
  if (!o) return alert("Data transaksi tidak ditemukan!");

  document.getElementById('mdlId').innerText = o.id;
  document.getElementById('mdlCust').innerText = o.name;
  document.getElementById('mdlDate').innerText = o.date;
  document.getElementById('mdlMethod').innerText = o.status + " (" + o.method + ")";
  document.getElementById('mdlTotal').innerText = "Rp " + (parseFloat(o.total) || 0).toLocaleString('id-ID');

  let itemsList = [];
  try {
    if (typeof o.items === 'string') itemsList = JSON.parse(o.items);
    else if (Array.isArray(o.items)) itemsList = o.items;
  } catch (e) { itemsList = []; }

  let itemsHtml = '';
  itemsList.forEach(i => {
    let fileStr = (i.fileName && i.fileName !== '-') ? ` <small class="text-muted">(File: ${escapeHtml(i.fileName)})</small>` : '';
    itemsHtml += `
      <div class="list-group-item d-flex justify-content-between align-items-center">
        <div>
          <strong>${escapeHtml(i.name || i.productId)}</strong>${fileStr}
          <div class="small text-secondary">${escapeHtml(i.desc || '')}</div>
        </div>
        <span class="fw-bold">Rp ${(parseFloat(i.subTotal) || 0).toLocaleString('id-ID')}</span>
      </div>
    `;
  });

  document.getElementById('mdlItemsContainer').innerHTML = itemsHtml || '<div class="p-2 text-muted">Tidak ada rincian item.</div>';
  new bootstrap.Modal(document.getElementById('txDetailModal')).show();
}

function bukaModalEditPelunasan(id) {
  const o = (cachedReportData.orders || []).find(item => item.id === id);
  if (!o) return alert("Data transaksi tidak ditemukan!");

  selectedOrderForEdit = o;
  let totalVal = parseFloat(o.total) || 0;
  let paidVal = parseFloat(o.paid) || 0;
  let hutang = totalVal - paidVal;

  document.getElementById('edtId').value = o.id;
  document.getElementById('edtTotalText').innerText = "Rp " + totalVal.toLocaleString('id-ID');
  document.getElementById('edtPaidText').innerText = "Rp " + paidVal.toLocaleString('id-ID');
  document.getElementById('edtHutangText').innerText = "Rp " + (hutang > 0 ? hutang.toLocaleString('id-ID') : '0 (Lunas)');
  document.getElementById('edtAmountInput').value = hutang > 0 ? hutang : 0;

  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById('edtPayDate').value = now.toISOString().slice(0, 16);

  new bootstrap.Modal(document.getElementById('txEditModal')).show();
}

function simpanPelunasanDpApp(e) {
  e.preventDefault();
  if (!selectedOrderForEdit) return;

  const addPaid = parseFloat(document.getElementById('edtAmountInput').value) || 0;
  if (addPaid <= 0) return alert("Masukkan nominal pelunasan yang valid!");

  const method = document.getElementById('edtMethodSelect').value;
  const payDateInput = document.getElementById('edtPayDate').value;
  let payDateStr = payDateInput ? payDateInput.replace('T', ' ') + ':00' : '';

  let currentPaid = parseFloat(selectedOrderForEdit.paid) || 0;
  let totalVal = parseFloat(selectedOrderForEdit.total) || 0;

  let newPaidTotal = currentPaid + addPaid;
  let newStatus = newPaidTotal >= totalVal ? "Lunas" : "Belum Lunas";

  showLoading("Menyimpan Pelunasan Kas...");

  apiFetch('/updatePaymentStatusFromApp', {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: selectedOrderForEdit.id,
      status: newStatus,
      totalPaid: newPaidTotal,
      method: method,
      addPaidAmount: addPaid,
      payDateStr: payDateStr
    })
  })
  .then(res => res.json())
  .then(() => {
    hideLoading();
    const modalInst = bootstrap.Modal.getInstance(document.getElementById('txEditModal'));
    if (modalInst) modalInst.hide();
    alert("Pelunasan berhasil disimpan!");
    loadReport();
  });
}

function hapusNota(id) {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (!canManageExpensesAndNotes(currentUser.role)) {
    return alert("Akses Ditolak! Hanya Supervisor, Owner, atau Admin yang dapat menghapus nota.");
  }

  if (confirm(`Hapus transaksi nota ${id}? Data di database D1 akan terhapus.`)) {
    showLoading("Menghapus Nota...");
    apiFetch('/deleteOrderFromApp', {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: id })
    })
    .then(res => res.json())
    .then(() => {
      hideLoading();
      alert("Nota berhasil dihapus!");
      loadReport();
    });
  }
}

function setExpenseFilterThisMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
  document.getElementById('expStartDate').value = `${y}-${m}-01`;
  document.getElementById('expEndDate').value = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
  renderExpenseList();
}

function renderExpenseList() {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  const tbody = document.getElementById('expenseTableBody');
  const thAksi = document.getElementById('thExpAksi');
  if (!tbody) return;

  const canEditExp = canManageExpensesAndNotes(currentUser.role);
  if (thAksi) {
    if (canEditExp) thAksi.classList.remove('d-none');
    else thAksi.classList.add('d-none');
  }

  // Default: bulan berjalan, hanya dipasang sekali saat pertama kali tampil
  const elStart = document.getElementById('expStartDate');
  const elEnd = document.getElementById('expEndDate');
  if (elStart && elEnd && !window.expDefaultApplied) {
    window.expDefaultApplied = true;
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
    elStart.value = `${y}-${m}-01`;
    elEnd.value = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
  }
  const fStart = elStart ? elStart.value : '';
  const fEnd = elEnd ? elEnd.value : '';

  const colSpan = canEditExp ? 5 : 4;
  const allExpenses = (cachedReportData && cachedReportData.expenses) || [];
  const expenses = allExpenses.filter(exp => {
    const d = String(exp.date || '').substring(0, 10);
    return (!fStart || d >= fStart) && (!fEnd || d <= fEnd);
  });
  if (expenses.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${colSpan}" class="text-center text-muted py-3">Belum ada data pengeluaran pada periode ini.</td></tr>`;
    return;
  }

  let rows = '';
  expenses.forEach(exp => {
    const costVal = parseFloat(exp.cost) || 0;
    const descText = exp.description || exp.desc || '-';
    const aksiTd = canEditExp ? `
      <td>
        <button class="btn btn-sm btn-outline-warning py-0 me-1" onclick="editPengeluaran('${exp.id}')">Edit</button>
        <button class="btn btn-sm btn-outline-danger py-0" onclick="hapusPengeluaran('${exp.id}')">Hapus</button>
      </td>` : '';
    rows += `
      <tr>
        <td>${escapeHtml(exp.date || '-')}</td>
        <td><strong>${escapeHtml(descText)}</strong></td>
        <td class="fw-bold text-danger">Rp ${costVal.toLocaleString('id-ID')}</td>
        <td class="small">${escapeHtml(exp.createdBy || '-')}</td>
        ${aksiTd}
      </tr>`;
  });
  tbody.innerHTML = rows;
}

function editPengeluaran(id) {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (!canManageExpensesAndNotes(currentUser.role)) {
    return alert("Hanya Supervisor, Owner, atau Admin yang dapat mengedit pengeluaran!");
  }
  const exp = (cachedReportData.expenses || []).find(item => item.id === id);
  if (!exp) return alert("Data pengeluaran tidak ditemukan!");

  document.getElementById('expEditId').value = exp.id;
  document.getElementById('expDesc').value = exp.description || exp.desc || '';
  document.getElementById('expCost').value = parseFloat(exp.cost) || 0;
  if (exp.date) {
    const formatted = String(exp.date).replace(' ', 'T').substring(0, 16);
    document.getElementById('expDate').value = formatted;
  }
  document.getElementById('expFormTitle').innerText = "✏️ Edit Pengeluaran Kasir";
  document.getElementById('btnSubmitExp').innerText = "Update Pengeluaran";
  document.getElementById('btnCancelEditExp').classList.remove('d-none');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function batalEditPengeluaran() {
  document.getElementById('expEditId').value = '';
  document.getElementById('expDesc').value = '';
  document.getElementById('expCost').value = '';
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  if (document.getElementById('expDate')) document.getElementById('expDate').value = now.toISOString().slice(0, 16);
  document.getElementById('expFormTitle').innerText = "💸 Input Pengeluaran Kasir";
  document.getElementById('btnSubmitExp').innerText = "Simpan Pengeluaran";
  document.getElementById('btnCancelEditExp').classList.add('d-none');
}

function hapusPengeluaran(id) {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (!canManageExpensesAndNotes(currentUser.role)) {
    return alert("Hanya Supervisor, Owner, atau Admin yang dapat menghapus pengeluaran!");
  }
  if (confirm(`Hapus pengeluaran ${id}? Data di database D1 akan terhapus.`)) {
    showLoading("Menghapus Pengeluaran...");
    apiFetch('/deleteExpenseFromApp', {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id })
    })
    .then(res => res.json())
    .then(() => {
      hideLoading();
      alert("Pengeluaran berhasil dihapus!");
      loadReport();
    });
  }
}

function submitPengeluaran(e) {
  e.preventDefault();
  const editId = document.getElementById('expEditId') ? document.getElementById('expEditId').value : '';
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (editId && !canManageExpensesAndNotes(currentUser.role)) {
    return alert("Akses Ditolak! Hanya Supervisor ke atas yang dapat mengubah pengeluaran.");
  }

  const descInput = document.getElementById('expDesc').value;
  const costInput = parseFloat(document.getElementById('expCost').value) || 0;
  const expDateInput = document.getElementById('expDate').value;

  if (!descInput || costInput <= 0) return alert("Mohon isi deskripsi dan nominal pengeluaran!");

  let finalDateStr = expDateInput ? expDateInput.replace('T', ' ') + ':00' : new Date().toISOString();
  const data = { id: editId || ("EXP-" + Date.now()), description: descInput, cost: costInput, createdAt: finalDateStr };

  showLoading(editId ? "Memperbarui Pengeluaran..." : "Menyimpan Pengeluaran...");
  apiFetch('/saveExpenseFromApp', {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  })
  .then(res => res.json())
  .then(() => {
    hideLoading();
    alert(editId ? "Pengeluaran Berhasil Diperbarui!" : "Pengeluaran Berhasil Disimpan!");
    batalEditPengeluaran();
    loadReport();
  });
}

let masterFetchedAt = 0;
const MASTER_TTL_MS = 5 * 60 * 1000; // data master dianggap baru selama 5 menit

// Dipanggil saat pindah tab Master: lewati unduh jika data masih baru
function openMasterTab() {
  if (Date.now() - masterFetchedAt < MASTER_TTL_MS) return;
  reloadMasterTabs();
}

function reloadMasterTabs() {
  masterFetchedAt = Date.now();
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  const adminAccess = isAdminRole(currentUser.role);

  showLoading("Memuat Master Data...");
  apiFetch('/getMasterData')
    .then(res => res.json())
    .then(res => {
      hideLoading();
      if (!res) return;
      
      masterProducts = res.products || [];
      masterCustomers = res.customers || [];

      let pRows = '';
      masterProducts.forEach(p => { 
        let priceNormal = parseFloat(p.price) || 0;
        let priceRes = parseFloat(p.priceReseller) || priceNormal;
        let category = p.category || 'Umum';
        pRows += `<tr>
          <td>${escapeHtml(p.id)}</td>
          <td><strong>${escapeHtml(p.name)}</strong></td>
          <td><span class="badge bg-info text-dark">${escapeHtml(category)}</span></td>
          <td>Rp ${priceNormal.toLocaleString('id-ID')}</td>
          <td>Rp ${priceRes.toLocaleString('id-ID')}</td>
          <td><span class="badge bg-secondary">${escapeHtml(p.calculationMethod)}</span></td>
          <td>
            <button class="btn btn-sm btn-warning py-0" onclick="editProduct('${escapeHtml(p.id)}','${escapeHtml(p.name)}','${escapeHtml(category)}',${priceNormal},${priceRes},'${escapeHtml(p.calculationMethod)}')">Edit</button>
            <button class="btn btn-sm btn-outline-danger py-0" onclick="hapusProduct('${escapeHtml(p.id)}')">Hapus</button>
          </td>
        </tr>`; 
      });
      document.getElementById('masterProductBody').innerHTML = pRows || '<tr><td colspan="7" class="text-center">Kosong</td></tr>';
      
      if (adminAccess) {
        let uRows = '';
        (res.users || []).forEach(u => { 
          let roleBadge = u.role === 'admin' ? 'bg-danger' : (u.role === 'owner' ? 'bg-primary' : 'bg-info text-dark');
          uRows += `<tr>
            <td>${escapeHtml(u.id)}</td>
            <td><strong>${escapeHtml(u.username)}</strong></td>
            <td>••••••</td>
            <td><span class="badge ${roleBadge}">${escapeHtml(u.role)}</span></td>
            <td>
              <button class="btn btn-sm btn-warning py-0" onclick="editUser('${escapeHtml(u.id)}','${escapeHtml(u.username)}','','${escapeHtml(u.role)}')">Edit</button>
              <button class="btn btn-sm btn-outline-danger py-0" onclick="hapusUser('${escapeHtml(u.id)}')">Hapus</button>
            </td>
          </tr>`; 
        });
        document.getElementById('masterUserBody').innerHTML = uRows || '<tr><td colspan="5" class="text-center">Kosong</td></tr>';
      }

      let cRows = '';
      masterCustomers.forEach(c => { 
        let badgeType = c.type === 'Reseller' ? '<span class="badge bg-warning text-dark fw-bold">⭐ Reseller</span>' : '<span class="badge bg-secondary">Umum</span>';
        cRows += `<tr>
          <td>${escapeHtml(c.id)}</td>
          <td><strong>${escapeHtml(c.name)}</strong></td>
          <td>${escapeHtml(c.phone)}</td>
          <td>${badgeType}</td>
          <td>
            <button class="btn btn-sm btn-warning py-0" onclick="editCustomer('${escapeHtml(c.id)}','${escapeHtml(c.name)}','${escapeHtml(c.phone)}','${escapeHtml(c.type || 'Umum')}')">Edit</button>
            <button class="btn btn-sm btn-outline-danger py-0" onclick="hapusCustomer('${escapeHtml(c.id)}')">Hapus</button>
          </td>
        </tr>`; 
      });
      document.getElementById('masterCustomerBody').innerHTML = cRows || '<tr><td colspan="5" class="text-center">Kosong</td></tr>';
    });
}

function openProductModal() {
  document.getElementById('pId').value = "PROD-" + Date.now().toString().slice(-4);
  document.getElementById('pName').value = "";
  document.getElementById('pCategory').value = "Outdoor";
  document.getElementById('pPrice').value = "";
  document.getElementById('pPriceReseller').value = "";
  document.getElementById('pMethod').value = "satuan";
  document.getElementById('lblModalProduct').innerText = "Tambah Produk Baru";
  new bootstrap.Modal(document.getElementById('modalProduct')).show();
}

function editProduct(id, name, cat, price, priceRes, method) {
  document.getElementById('pId').value = id;
  document.getElementById('pName').value = name;
  document.getElementById('pCategory').value = cat;
  document.getElementById('pPrice').value = price;
  document.getElementById('pPriceReseller').value = priceRes;
  document.getElementById('pMethod').value = method;
  document.getElementById('lblModalProduct').innerText = "Edit Produk";
  new bootstrap.Modal(document.getElementById('modalProduct')).show();
}

function saveProductForm(e) {
  e.preventDefault();
  showLoading("Menyimpan Produk...");
  const data = {
    id: document.getElementById('pId').value,
    name: document.getElementById('pName').value,
    category: document.getElementById('pCategory').value,
    price: parseFloat(document.getElementById('pPrice').value) || 0,
    priceReseller: parseFloat(document.getElementById('pPriceReseller').value) || 0,
    calculationMethod: document.getElementById('pMethod').value
  };
  apiFetch('/saveProductData', {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  })
  .then(res => res.json())
  .then(() => {
    hideLoading();
    bootstrap.Modal.getInstance(document.getElementById('modalProduct')).hide();
    reloadMasterTabs();
    alert("Produk Berhasil Disimpan!");
  });
}

function hapusProduct(id) {
  if (confirm("Hapus produk ini?")) {
    showLoading("Menghapus Produk...");
    apiFetch('/deleteProductData', {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: id })
    })
    .then(res => res.json())
    .then(() => { hideLoading(); reloadMasterTabs(); alert("Produk Berhasil Dihapus!"); });
  }
}

function openUserModal() {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (!isAdminRole(currentUser.role)) return alert("Akses Ditolak! Hanya Admin yang dapat menambah akun.");

  document.getElementById('uId').value = ""; // ID dibuat server untuk user baru
  document.getElementById('uName').value = "";
  document.getElementById('uPass').value = "";
  document.getElementById('uPass').required = true;
  document.getElementById('uPassHint').innerText = "(Wajib diisi untuk user baru)";
  document.getElementById('uRole').value = "kasir";
  document.getElementById('lblModalUser').innerText = "Tambah Karyawan Baru";
  new bootstrap.Modal(document.getElementById('modalUser')).show();
}

function editUser(id, username, password, role) {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (!isAdminRole(currentUser.role)) return alert("Akses Ditolak! Hanya Admin yang dapat mengedit akun.");

  document.getElementById('uId').value = id;
  document.getElementById('uName').value = username;
  document.getElementById('uPass').value = password;
  document.getElementById('uPass').required = false;
  document.getElementById('uPassHint').innerText = "(Kosongkan jika password tidak diubah)";
  document.getElementById('uRole').value = role;
  document.getElementById('lblModalUser').innerText = "Edit Karyawan";
  new bootstrap.Modal(document.getElementById('modalUser')).show();
}

function saveUserForm(e) {
  e.preventDefault();
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (!isAdminRole(currentUser.role)) return alert("Akses Ditolak! Hanya Admin yang dapat menyimpan akun.");

  showLoading("Menyimpan User...");
  const data = {
    id: document.getElementById('uId').value,
    username: document.getElementById('uName').value,
    password: document.getElementById('uPass').value,
    role: document.getElementById('uRole').value
  };
  apiFetch('/saveUserData', {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  })
  .then(res => res.json())
  .then(js => {
    hideLoading();
    if (!js.success) { alert(js.message || "Gagal menyimpan user."); return; }
    bootstrap.Modal.getInstance(document.getElementById('modalUser')).hide();
    reloadMasterTabs();
    alert("Karyawan Berhasil Disimpan!");
  })
  .catch(() => { hideLoading(); alert("Gagal menyimpan user. Periksa koneksi."); });
}

function hapusUser(id) {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (!isAdminRole(currentUser.role)) return alert("Akses Ditolak! Hanya Admin yang dapat menghapus akun.");

  if (confirm("Hapus karyawan ini?")) {
    showLoading("Menghapus User...");
    apiFetch('/deleteUserData', {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: id })
    })
    .then(res => res.json())
    .then(() => { hideLoading(); reloadMasterTabs(); alert("User Berhasil Dihapus!"); });
  }
}

function openCustomerModal() {
  document.getElementById('cId').value = "CUST-" + Date.now().toString().slice(-4);
  document.getElementById('cName').value = "";
  document.getElementById('cPhone').value = "";
  document.getElementById('cType').value = "Umum";
  document.getElementById('lblModalCust').innerText = "Tambah Pelanggan Baru";
  new bootstrap.Modal(document.getElementById('modalCustomer')).show();
}

function editCustomer(id, name, phone, type) {
  document.getElementById('cId').value = id;
  document.getElementById('cName').value = name;
  document.getElementById('cPhone').value = phone;
  document.getElementById('cType').value = type;
  document.getElementById('lblModalCust').innerText = "Edit Pelanggan";
  new bootstrap.Modal(document.getElementById('modalCustomer')).show();
}

function saveCustomerForm(e) {
  e.preventDefault();
  showLoading("Menyimpan Pelanggan...");
  const data = {
    id: document.getElementById('cId').value,
    name: document.getElementById('cName').value,
    phone: document.getElementById('cPhone').value,
    type: document.getElementById('cType').value
  };
  apiFetch('/saveCustomerData', {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  })
  .then(res => res.json())
  .then(() => {
    hideLoading();
    bootstrap.Modal.getInstance(document.getElementById('modalCustomer')).hide();
    reloadMasterTabs();
    alert("Pelanggan Berhasil Disimpan!");
  });
}

function hapusCustomer(id) {
  if (confirm("Hapus pelanggan ini?")) {
    showLoading("Menghapus Pelanggan...");
    apiFetch('/deleteCustomerData', {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: id })
    })
    .then(res => res.json())
    .then(() => { hideLoading(); reloadMasterTabs(); alert("Pelanggan Berhasil Dihapus!"); });
  }
}

function submitSettings(e) {
  e.preventDefault();
  const data = { 
    shopName: document.getElementById('setShopName').value, 
    address: document.getElementById('setAddress').value, 
    phone: document.getElementById('setPhone').value, 
    logoUrl: document.getElementById('setLogoUrl').value,
    printerWidth: document.getElementById('setPrinterWidth').value,
    receiptFooter: document.getElementById('setReceiptFooter').value,
    appTitle: document.getElementById('setAppTitle').value,
    faviconUrl: document.getElementById('setFaviconUrl').value
  };
  showLoading("Menyimpan Pengaturan Toko...");
  apiFetch('/saveShopSettings', {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  })
  .then(res => res.json())
  .then(() => {
    hideLoading();
    shopInfo = { ...shopInfo, ...data };
    applyBranding(data);
    applyPrinterWidthUI(shopInfo.printerWidth);
    updateTotalCalculations();
    alert("Pengaturan Toko Berhasil Disimpan!"); 
  });
}

function renderFilteredTransactionsTab() {
  const custFilter = (document.getElementById('txFilterCust') ? document.getElementById('txFilterCust').value : '').toLowerCase().trim();
  const itemFilter = (document.getElementById('txFilterItem') ? document.getElementById('txFilterItem').value : '').toLowerCase().trim();
  const statusFilter = (document.getElementById('txFilterStatus') ? document.getElementById('txFilterStatus').value : '').toLowerCase().trim();
  const startDateVal = document.getElementById('txStartDate') ? document.getElementById('txStartDate').value : '';
  const endDateVal = document.getElementById('txEndDate') ? document.getElementById('txEndDate').value : '';

  let rowsHtml = '';
  const ordersArr = (cachedReportData && cachedReportData.orders) ? cachedReportData.orders : [];

  ordersArr.forEach(o => {
    let itemsList = [];
    try { 
      if (typeof o.items === 'string') itemsList = JSON.parse(o.items);
      else if (Array.isArray(o.items)) itemsList = o.items;
    } catch(e) { itemsList = [{ name: "Item Cetak", desc: String(o.items || ''), fileName: '-' }]; }

    let oDateStr = o.date ? String(o.date).substring(0, 10) : '';
    let matchStart = startDateVal ? (oDateStr >= startDateVal) : true;
    let matchEnd = endDateVal ? (oDateStr <= endDateVal) : true;
    const matchCust = (o.name || '').toLowerCase().includes(custFilter) || (o.id || '').toLowerCase().includes(custFilter);

    let oStatusClean = (o.status || '').toLowerCase();
    let matchStatus = true;
    if (statusFilter === 'lunas') matchStatus = (oStatusClean === 'lunas');
    else if (statusFilter === 'belum lunas') matchStatus = (oStatusClean !== 'lunas');

    let matchItem = (itemFilter === '');
    let itemsTextHtml = '<ul class="mb-0 ps-3 small">';
    if (Array.isArray(itemsList)) {
      itemsList.forEach(i => {
        let itemName = i.name || i.productId || 'Item';
        let fName = (i.fileName && i.fileName !== '-') ? i.fileName : (i.desc || '');
        itemsTextHtml += `<li><strong>${escapeHtml(itemName)}</strong> (${escapeHtml(fName)})</li>`;
        if (itemFilter !== '' && (itemName.toLowerCase().includes(itemFilter) || fName.toLowerCase().includes(itemFilter))) matchItem = true;
      });
    }
    itemsTextHtml += '</ul>';

    if (matchStart && matchEnd && matchCust && matchStatus && matchItem) {
      let totalVal = parseFloat(o.total) || 0;
      let paidVal = parseFloat(o.paid) || 0;
      let sisaHutang = totalVal - paidVal;
      if (sisaHutang < 0) sisaHutang = 0;

      let isLunas = oStatusClean === 'lunas';
      let badgStatus = isLunas ? '<span class="badge bg-success">Lunas</span>' : `<span class="badge bg-danger">DP: Rp ${paidVal.toLocaleString('id-ID')} | Sisa: Rp ${sisaHutang.toLocaleString('id-ID')}</span>`;

      rowsHtml += `
        <tr>
          <td><strong>${escapeHtml(o.id)}</strong></td>
          <td><strong>${escapeHtml(o.name)}</strong></td>
          <td class="small">${escapeHtml(o.date)}</td>
          <td>${itemsTextHtml}</td>
          <td class="fw-bold text-primary">Rp ${totalVal.toLocaleString('id-ID')}</td>
          <td>${badgStatus}</td>
          <td>
            <button class="btn btn-sm btn-info text-white py-0" onclick="lihatRincianModal('${o.id}')">👁️ Lihat</button>
            <button class="btn btn-sm btn-outline-primary py-0" onclick="cetakUlangNota('${o.id}')">Cetak</button>
            <button class="btn btn-sm btn-warning py-0" onclick="bukaModalEditPelunasan('${o.id}')">Pelunasan</button>
          </td>
        </tr>`;
    }
  });

  const bodyEl = document.getElementById('txReportTableBody');
  if (bodyEl) bodyEl.innerHTML = rowsHtml || '<tr><td colspan="7" class="text-center text-muted py-4">Tidak ada data transaksi.</td></tr>';
}

function populateCategoryFilterDropdown() {
  const elCat = document.getElementById('prodCategorySelect');
  if (!elCat || elCat.options.length > 1) return;
  let options = '<option value="">-- Semua Kategori --</option>';
  (masterCategories || []).forEach(c => { options += `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`; });
  elCat.innerHTML = options;
}

function renderProductSalesReportTab() {
  const searchVal = (document.getElementById('prodSearchInput') ? document.getElementById('prodSearchInput').value : '').toLowerCase().trim();
  const catFilter = (document.getElementById('prodCategorySelect') ? document.getElementById('prodCategorySelect').value : '').toLowerCase().trim();
  const startDateVal = document.getElementById('prodStartDate') ? document.getElementById('prodStartDate').value : '';
  const endDateVal = document.getElementById('prodEndDate') ? document.getElementById('prodEndDate').value : '';

  const rawDetails = (cachedReportData && cachedReportData.rawOrderDetails) ? cachedReportData.rawOrderDetails : [];
  let mapBarang = {};

  rawDetails.forEach(item => {
    let itemDateOnly = item.date ? String(item.date).substring(0, 10) : '';
    let matchStart = startDateVal ? (itemDateOnly >= startDateVal) : true;
    let matchEnd = endDateVal ? (itemDateOnly <= endDateVal) : true;
    let matchSearch = (item.nama || '').toLowerCase().includes(searchVal);
    let itemCat = (item.kategori || '').toLowerCase().trim();
    let matchCat = catFilter ? (itemCat === catFilter) : true;

    if (matchStart && matchEnd && matchSearch && matchCat) {
      let key = item.nama;
      if (!mapBarang[key]) mapBarang[key] = { nama: item.nama, kategori: item.kategori || 'Umum', totalQty: 0, totalM2: 0, totalOmset: 0 };
      mapBarang[key].totalQty += item.qty;
      mapBarang[key].totalM2 += item.totalM2;
      mapBarang[key].totalOmset += item.subtotal;
    }
  });

  let prodData = Object.values(mapBarang);
  prodData.sort((a, b) => b.totalOmset - a.totalOmset);

  let rowsHtml = '', no = 1;
  prodData.forEach(p => {
    rowsHtml += `
      <tr>
        <td>${no++}</td>
        <td><strong>${escapeHtml(p.nama)}</strong></td>
        <td><span class="badge bg-info text-dark">${escapeHtml(p.kategori)}</span></td>
        <td class="fw-bold">${p.totalQty.toLocaleString('id-ID')}</td>
        <td>${p.totalM2 > 0 ? p.totalM2.toFixed(2) + ' m²' : '-'}</td>
        <td class="fw-bold text-success">Rp ${p.totalOmset.toLocaleString('id-ID')}</td>
      </tr>`;
  });

  const bodyEl = document.getElementById('prodSalesReportTableBody');
  if (bodyEl) bodyEl.innerHTML = rowsHtml || '<tr><td colspan="6" class="text-center text-muted py-4">Tidak ada data.</td></tr>';
}

function resetProdFilter() {
  if (document.getElementById('prodStartDate')) document.getElementById('prodStartDate').value = '';
  if (document.getElementById('prodEndDate')) document.getElementById('prodEndDate').value = '';
  if (document.getElementById('prodCategorySelect')) document.getElementById('prodCategorySelect').value = '';
  if (document.getElementById('prodSearchInput')) document.getElementById('prodSearchInput').value = '';
  renderProductSalesReportTab();
}

function renderMonthlyDailyReportTab() {
  const monthInput = document.getElementById('monthlyFilterMonth');
  let selectedMonth = monthInput ? monthInput.value : '';

  if (!selectedMonth) {
    const now = new Date();
    selectedMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (monthInput) monthInput.value = selectedMonth;
  }

  const cashFlowList = (cachedReportData && cachedReportData.cashFlowList) ? cachedReportData.cashFlowList : [];
  let mapDaily = {};

  cashFlowList.forEach(cf => {
    if (!cf.date) return;
    const dateOnly = String(cf.date).substring(0, 10);
    if (dateOnly.substring(0, 7) === selectedMonth) {
      if (!mapDaily[dateOnly]) mapDaily[dateOnly] = { cash: 0, transfer: 0, qris: 0, masuk: 0, keluar: 0 };
      const amount = parseFloat(cf.amount) || 0;
      if (cf.type === 'Masuk') {
        mapDaily[dateOnly].masuk += amount;
        const m = (cf.method || 'Cash').toLowerCase();
        if (m === 'cash' || m === 'tunai') mapDaily[dateOnly].cash += amount;
        else if (m === 'transfer') mapDaily[dateOnly].transfer += amount;
        else if (m === 'qris') mapDaily[dateOnly].qris += amount;
        else mapDaily[dateOnly].cash += amount;
      } else if (cf.type === 'Keluar' || cf.type === 'Pengeluaran') {
        mapDaily[dateOnly].keluar += amount;
      }
    }
  });

  const sortedDates = Object.keys(mapDaily).sort();
  let rowsHtml = '', grandMasuk = 0, grandKeluar = 0, no = 1;

  sortedDates.forEach(dateStr => {
    const { cash, transfer, qris, masuk, keluar } = mapDaily[dateStr];
    const nett = masuk - keluar;
    grandMasuk += masuk; grandKeluar += keluar;
    rowsHtml += `
      <tr>
        <td>${no++}</td>
        <td><strong>${escapeHtml(dateStr)}</strong></td>
        <td class="text-end text-success">Rp ${cash.toLocaleString('id-ID')}</td>
        <td class="text-end text-primary">Rp ${transfer.toLocaleString('id-ID')}</td>
        <td class="text-end text-warning">Rp ${qris.toLocaleString('id-ID')}</td>
        <td class="text-end text-success fw-bold">Rp ${masuk.toLocaleString('id-ID')}</td>
        <td class="text-end text-danger fw-bold">Rp ${keluar.toLocaleString('id-ID')}</td>
        <td class="text-end fw-bold ${nett >= 0 ? 'text-primary' : 'text-danger'}">Rp ${nett.toLocaleString('id-ID')}</td>
      </tr>`;
  });

  const bodyEl = document.getElementById('monthlyReportTableBody');
  if (bodyEl) bodyEl.innerHTML = rowsHtml || '<tr><td colspan="8" class="text-center text-muted py-4">Tidak ada data bulan ini.</td></tr>';

  if (document.getElementById('repMonthlyTotalIn')) document.getElementById('repMonthlyTotalIn').innerText = "Rp " + grandMasuk.toLocaleString('id-ID');
  if (document.getElementById('repMonthlyTotalOut')) document.getElementById('repMonthlyTotalOut').innerText = "Rp " + grandKeluar.toLocaleString('id-ID');
  if (document.getElementById('repMonthlyNetBalance')) document.getElementById('repMonthlyNetBalance').innerText = "Rp " + (grandMasuk - grandKeluar).toLocaleString('id-ID');
}

function cetakUlangNota(id) {
  const o = (cachedReportData.orders || []).find(item => item.id === id);
  if (!o) return alert("Data transaksi tidak ditemukan!");
  let itemsList = [];
  try { itemsList = typeof o.items === 'string' ? JSON.parse(o.items) : o.items; } catch(e) { itemsList = []; }

  let totalVal = parseFloat(o.total) || 0;
  let paidVal = parseFloat(o.paid) || 0;
  let discountVal = parseFloat(o.discount) || 0;
  let roundVal = parseFloat(o.roundAmount) || 0;
  let subtotalVal = totalVal + discountVal - roundVal;

  buildReceiptHtml(subtotalVal, discountVal, totalVal, itemsList, o.name, o.method, paidVal, o.id, o.date, roundVal);
  triggerThermalPrint();
}

function cetakLaporanOmsetPDF() {
  const elStart = document.getElementById('filterStartDate');
  const elEnd = document.getElementById('filterEndDate');
  const elSales = document.getElementById('repSales');
  const elSearch = document.getElementById('searchFilter');
  const elStatus = document.getElementById('filterStatusSelect');

  const start = (elStart && elStart.value) ? elStart.value : 'Semua';
  const end = (elEnd && elEnd.value) ? elEnd.value : 'Semua';
  const totalOmset = elSales ? elSales.innerText : 'Rp 0';
  const custFilter = elSearch ? elSearch.value : '';
  const statusFilter = elStatus ? elStatus.value : '';

  let judulLaporan = "LAPORAN PENJUALAN & OMSET";
  if (statusFilter === 'Belum Lunas') {
    judulLaporan = "LAPORAN PENAGIHAN PIUTANG PELANGGAN";
  }

  const startDate = elStart ? elStart.value : '';
  const endDate = elEnd ? elEnd.value : '';
  const searchVal = (elSearch ? elSearch.value : '').toLowerCase();
  const selectedStatus = elStatus ? elStatus.value : '';

  let cleanRowsHtml = '';
  let totalSisaPiutangRiil = 0;

  const filteredOrders = (cachedReportData.orders || []).filter(o => {
    const matchKeywords = o.id.toLowerCase().includes(searchVal) || o.name.toLowerCase().includes(searchVal);
    let oDateStr = o.date ? String(o.date).substring(0, 10) : '';
    let matchStart = startDate ? (oDateStr >= startDate) : true;
    let matchEnd = endDate ? (oDateStr <= endDate) : true;
    
    let oStatusClean = (o.status || '').toLowerCase();
    let matchStatus = true;
    if (selectedStatus === 'Lunas') matchStatus = (oStatusClean === 'lunas');
    if (selectedStatus === 'Belum Lunas') matchStatus = (oStatusClean !== 'lunas');

    return matchKeywords && matchStart && matchEnd && matchStatus;
  });

  filteredOrders.forEach(o => {
    let tot = parseFloat(o.total) || 0;
    let pd = parseFloat(o.paid) || 0;
    let sisaHutang = tot - pd;
    if (sisaHutang < 0) sisaHutang = 0;

    totalSisaPiutangRiil += sisaHutang;

    let infoBadge = o.status === 'Lunas' 
      ? 'Lunas' 
      : `DP: Rp ${pd.toLocaleString('id-ID')} <br><span style="color:red; font-weight:bold;">Sisa: Rp ${sisaHutang.toLocaleString('id-ID')}</span>`;

    cleanRowsHtml += `
      <tr>
        <td style="border: 1px solid #ccc; padding: 6px;"><strong>${escapeHtml(o.id)}</strong></td>
        <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(o.name)}</td>
        <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(o.date)}</td>
        <td style="border: 1px solid #ccc; padding: 6px; font-weight: bold;">Rp ${tot.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(o.kasir || 'Kasir')}</td>
        <td style="border: 1px solid #ccc; padding: 6px;">${infoBadge}</td>
      </tr>
    `;
  });

  const htmlPdf = `
    <div style="padding: 10px; font-family: Arial, sans-serif;">
      <div style="text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 15px;">
        <h2 style="margin:0; font-weight: bold;">${escapeHtml(shopInfo.shopName || 'TEST APLIKASI 2027')}</h2>
        <div style="font-size: 12px;">${escapeHtml(shopInfo.address || '-')} | Telp: ${escapeHtml(shopInfo.phone || '-')}</div>
        <h4 style="margin: 10px 0 0 0; text-decoration: underline;">${judulLaporan}</h4>
        <div style="font-size: 11px;">Periode: ${escapeHtml(start)} s/d ${escapeHtml(end)} ${custFilter ? '| Filter: ' + escapeHtml(custFilter) : ''}</div>
      </div>

      <div style="border: 1px solid #cbd5e1; background-color: #f8fafc; padding: 10px; border-radius: 6px; margin-bottom: 15px;">
        <table style="width:100%; font-size: 12px;">
          <tr>
            <td><strong>TOTAL OMSET TERFILTER:</strong> ${totalOmset}</td>
            <td><strong>TOTAL SISA PIUTANG:</strong> <span style="color:red; font-weight:bold;">Rp ${totalSisaPiutangRiil.toLocaleString('id-ID')}</span></td>
          </tr>
        </table>
      </div>

      <table style="width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 20px;">
        <thead>
          <tr style="background-color: #f1f5f9; text-align: left;">
            <th style="border: 1px solid #ccc; padding: 6px;">ID Nota</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Pelanggan</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Tanggal</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Total Nota</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Kasir</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Status Bayar</th>
          </tr>
        </thead>
        <tbody>
          ${cleanRowsHtml || '<tr><td colspan="6" style="text-align:center; padding:10px;">Tidak ada data terfilter</td></tr>'}
        </tbody>
      </table>

      <div style="margin-top: 30px; display: flex; justify-content: space-between; font-size: 11px;">
        <div style="text-align:center; width: 200px;">
          <div>Penerima / Owner</div>
          <br><br><br>
          <div>( ............................ )</div>
        </div>
        <div style="text-align:center; width: 200px;">
          <div>Kasir / Admin</div>
          <br><br><br>
          <div>( ............................ )</div>
        </div>
      </div>

      <div style="margin-top: 25px; text-align: right; font-size: 10px; color: #666;">Dicetak pada: ${new Date().toLocaleString('id-ID')}</div>
    </div>
  `;

  document.getElementById('pdfKasReportArea').innerHTML = htmlPdf;
  document.body.classList.remove('print-mode-thermal');
  document.body.classList.add('print-mode-pdf');

  setTimeout(() => {
    window.print();
    document.body.classList.remove('print-mode-pdf');
  }, 150);
}

function cetakLaporanKasPDF() {
  const elKasStart = document.getElementById('kasStartDate');
  const elKasEnd = document.getElementById('kasEndDate');
  const elIn = document.getElementById('repCashIn');
  const elOut = document.getElementById('repExpenses');
  const elBal = document.getElementById('repCashBalance');
  const elCash = document.getElementById('repKasCash');
  const elTransfer = document.getElementById('repKasTransfer');
  const elQris = document.getElementById('repKasQRIS');

  const kasStart = (elKasStart && elKasStart.value) ? elKasStart.value : 'Semua';
  const kasEnd = (elKasEnd && elKasEnd.value) ? elKasEnd.value : 'Semua';
  const totalIn = elIn ? elIn.innerText : 'Rp 0';
  const totalOut = elOut ? elOut.innerText : 'Rp 0';
  const balance = elBal ? elBal.innerText : 'Rp 0';
  const cCash = elCash ? elCash.innerText : 'Rp 0';
  const cTransfer = elTransfer ? elTransfer.innerText : 'Rp 0';
  const cQris = elQris ? elQris.innerText : 'Rp 0';

  const cashFlowArr = (cachedReportData && cachedReportData.cashFlowList) ? cachedReportData.cashFlowList : [];

  let totalCashIn = 0;
  let totalCashOut = 0;
  let rowsKasHtml = '';

  cashFlowArr.forEach(cf => {
    const cfDateOnly = cf.date ? String(cf.date).substring(0, 10) : '';
    const matchStart = (elKasStart && elKasStart.value) ? (cfDateOnly >= elKasStart.value) : true;
    const matchEnd = (elKasEnd && elKasEnd.value) ? (cfDateOnly <= elKasEnd.value) : true;

    if (matchStart && matchEnd) {
      let amountVal = parseFloat(cf.amount) || 0;
      let rincianOrderText = '';

      const isCash = (cf.method === 'Cash' || cf.method === 'Tunai');
      if (cf.type === 'Masuk' && isCash) {
        totalCashIn += amountVal;
      } else if ((cf.type === 'Keluar' || cf.type === 'Pengeluaran') && isCash) {
        totalCashOut += amountVal;
      }

      if (cf.desc && cf.desc.startsWith("Order:")) {
        const matchId = cf.desc.match(/\((P-[0-9]+)\)/);
        if (matchId && matchId[1]) {
          const orderObj = (cachedReportData.orders || []).find(o => o.id === matchId[1]);
          if (orderObj) {
            try {
              let itemsList = typeof orderObj.items === 'string' ? JSON.parse(orderObj.items) : orderObj.items;
              if (Array.isArray(itemsList)) {
                let subDetails = [];
                itemsList.forEach(i => {
                  let f = (i.fileName && i.fileName !== '-') ? ` [File: ${escapeHtml(i.fileName)}]` : '';
                  subDetails.push(`${escapeHtml(i.name)}${f}`);
                });
                if (subDetails.length > 0) {
                  rincianOrderText = `<div style="font-size: 10px; color: #475569; margin-top:2px;">↳ ${subDetails.join(', ')}</div>`;
                }
              }
            } catch(e) {}
          }
        }
      }

      const isKeluar = (cf.type === 'Keluar' || cf.type === 'Pengeluaran');
      const rowBgStyle = isKeluar ? 'background-color: #fee2e2;' : '';

      rowsKasHtml += `
        <tr style="${rowBgStyle}">
          <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(cf.date)}</td>
          <td style="border: 1px solid #ccc; padding: 6px;"><strong>${escapeHtml(cf.type)}</strong></td>
          <td style="border: 1px solid #ccc; padding: 6px;">
            <div><strong>${escapeHtml(cf.desc)}</strong></div>
            ${rincianOrderText}
          </td>
          <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(cf.method)}</td>
          <td style="border: 1px solid #ccc; padding: 6px; font-weight:bold; color: ${isKeluar ? '#dc2626' : '#16a34a'};">
            Rp ${amountVal.toLocaleString('id-ID')}
          </td>
        </tr>
      `;
    }
  });

  const totalSetorCash = totalCashIn - totalCashOut;
  const tanggalSetor = new Date().toLocaleDateString('id-ID', { year: 'numeric', month: '2-digit', day: '2-digit' });

  const htmlPdf = `
    <div style="padding: 10px; font-family: Arial, sans-serif;">
      <div style="text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 15px;">
        <h2 style="margin:0; font-weight: bold;">${escapeHtml(shopInfo.shopName || 'TEST APLIKASI 2027')}</h2>
        <div style="font-size: 12px;">${escapeHtml(shopInfo.address || '-')} | Telp: ${escapeHtml(shopInfo.phone || '-')}</div>
        <h4 style="margin: 10px 0 0 0; text-decoration: underline;">LAPORAN JURNAL ARUS KAS</h4>
        <div style="font-size: 11px;">Periode: ${escapeHtml(kasStart)} s/d ${escapeHtml(kasEnd)}</div>
      </div>

      <h5 style="margin-bottom: 8px; font-weight:bold;">Rincian Mutasi Arus Kas:</h5>
      <table style="width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 20px;">
        <thead>
          <tr style="background-color: #f1f5f9; text-align: left;">
            <th style="border: 1px solid #ccc; padding: 6px;">Tanggal</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Jenis</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Keterangan & Rincian Item</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Metode</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Jumlah</th>
          </tr>
        </thead>
        <tbody>
          ${rowsKasHtml || '<tr><td colspan="5" style="text-align:center; padding:10px;">Tidak ada mutasi kas terfilter.</td></tr>'}
        </tbody>
      </table>

      <div style="border: 2px solid #334155; background-color: #f8fafc; padding: 12px; border-radius: 6px; margin-top: 20px;">
        <h5 style="margin: 0 0 10px 0; font-weight: bold; text-decoration: underline; text-align: center; color: #1e293b;">RINGKASAN TOTAL ARUS KAS</h5>
        
        <table style="width:100%; font-size: 12px; border-collapse: collapse;">
          <tr style="font-weight: bold;">
            <td style="padding: 6px; border: 1px solid #cbd5e1; background:#e2e8f0; width:33%;">Kas Masuk: ${totalIn}</td>
            <td style="padding: 6px; border: 1px solid #cbd5e1; background:#fecaca; color:#991b1b; width:33%;">Kas Keluar: ${totalOut}</td>
            <td style="padding: 6px; border: 1px solid #cbd5e1; background:#cbd5e1; width:34%; font-size:13px;">Sisa Saldo: ${balance}</td>
          </tr>
          <tr style="font-weight: bold; font-size: 11px;">
            <td style="padding: 6px; border: 1px solid #cbd5e1; background:#dcfce7; color:#166534;">↳ Cash: ${cCash}</td>
            <td style="padding: 6px; border: 1px solid #cbd5e1; background:#fef9c3; color:#854d0e;">↳ Transfer: ${cTransfer}</td>
            <td style="padding: 6px; border: 1px solid #cbd5e1; background:#dbeafe; color:#1e40af;">↳ QRIS: ${cQris}</td>
          </tr>
        </table>

        <div style="margin-top: 12px; padding: 10px; background-color: #e8f5e9; border: 2px dashed #2e7d32; border-radius: 6px; text-align: center;">
          <span style="font-size: 12px; font-weight: bold; color: #1b5e20;">
            💵 JUMLAH CASH DISETOR HARI INI (${tanggalSetor}):
          </span>
          <div style="font-size: 18px; font-weight: bold; color: #2e7d32; margin-top: 2px;">
            Rp ${totalSetorCash.toLocaleString('id-ID')}
          </div>
          <small style="color: #555; font-size: 10px; display: block; margin-top: 2px;">
            (Rumus: Cash Masuk [Rp ${totalCashIn.toLocaleString('id-ID')}] - Cash Keluar [Rp ${totalCashOut.toLocaleString('id-ID')}])
          </small>
        </div>
      </div>

      <div style="margin-top: 25px; text-align: right; font-size: 10px; color: #666;">Dicetak pada: ${new Date().toLocaleString('id-ID')}</div>
    </div>
  `;

  document.getElementById('pdfKasReportArea').innerHTML = htmlPdf;
  document.body.classList.remove('print-mode-thermal');
  document.body.classList.add('print-mode-pdf');

  setTimeout(() => {
    window.print();
    document.body.classList.remove('print-mode-pdf');
  }, 150);
}

function cetakDaftarTransaksiPDF() {
  const ordersArr = (cachedReportData && cachedReportData.orders) ? cachedReportData.orders : [];
  
  const custFilter = (document.getElementById('txFilterCust') ? document.getElementById('txFilterCust').value : '').toLowerCase().trim();
  const itemFilter = (document.getElementById('txFilterItem') ? document.getElementById('txFilterItem').value : '').toLowerCase().trim();
  const statusFilter = (document.getElementById('txFilterStatus') ? document.getElementById('txFilterStatus').value : '').toLowerCase().trim();
  const startDateVal = document.getElementById('txStartDate') ? document.getElementById('txStartDate').value : '';
  const endDateVal = document.getElementById('txEndDate') ? document.getElementById('txEndDate').value : '';

  let cleanRowsHtml = '';
  let grandTotalNota = 0;
  let grandTotalSisaPiutang = 0;

  ordersArr.forEach(o => {
    let itemsList = [];
    try { 
      if (typeof o.items === 'string') itemsList = JSON.parse(o.items);
      else if (Array.isArray(o.items)) itemsList = o.items;
    } catch(e) { itemsList = [{ name: "Item Cetak", desc: String(o.items || ''), fileName: '-' }]; }

    let oDateStr = o.date ? String(o.date).substring(0, 10) : '';
    let matchStart = startDateVal ? (oDateStr >= startDateVal) : true;
    let matchEnd = endDateVal ? (oDateStr <= endDateVal) : true;
    const matchCust = (o.name || '').toLowerCase().includes(custFilter) || (o.id || '').toLowerCase().includes(custFilter);

    let oStatusClean = (o.status || '').toLowerCase();
    let matchStatus = true;
    if (statusFilter === 'lunas') matchStatus = (oStatusClean === 'lunas');
    else if (statusFilter === 'belum lunas') matchStatus = (oStatusClean !== 'lunas');

    let matchItem = (itemFilter === '');
    let itemsTextHtml = '<ul style="margin:0; padding-left:15px; font-size:10px;">';
    if (Array.isArray(itemsList)) {
      itemsList.forEach(i => {
        let itemName = i.name || i.productId || 'Item';
        let fName = (i.fileName && i.fileName !== '-') ? i.fileName : (i.desc || '');
        itemsTextHtml += `<li><strong>${escapeHtml(itemName)}</strong> (${escapeHtml(fName)})</li>`;
        if (itemFilter !== '' && (itemName.toLowerCase().includes(itemFilter) || fName.toLowerCase().includes(itemFilter))) matchItem = true;
      });
    }
    itemsTextHtml += '</ul>';

    if (matchStart && matchEnd && matchCust && matchStatus && matchItem) {
      let totalVal = parseFloat(o.total) || 0;
      let paidVal = parseFloat(o.paid) || 0;
      let sisaHutang = totalVal - paidVal;
      if (sisaHutang < 0) sisaHutang = 0;
      
      grandTotalNota += totalVal;
      grandTotalSisaPiutang += sisaHutang;

      let statusTxt = oStatusClean === 'lunas' 
        ? 'Lunas' 
        : `DP: Rp ${paidVal.toLocaleString('id-ID')} <br><span style="color:red; font-weight:bold;">Sisa: Rp ${sisaHutang.toLocaleString('id-ID')}</span>`;

      cleanRowsHtml += `
        <tr>
          <td style="border: 1px solid #ccc; padding: 6px;"><strong>${escapeHtml(o.id)}</strong></td>
          <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(o.name)}</td>
          <td style="border: 1px solid #ccc; padding: 6px; font-size:10px;">${escapeHtml(o.date)}</td>
          <td style="border: 1px solid #ccc; padding: 6px;">${itemsTextHtml}</td>
          <td style="border: 1px solid #ccc; padding: 6px; font-weight:bold;">Rp ${totalVal.toLocaleString('id-ID')}</td>
          <td style="border: 1px solid #ccc; padding: 6px;">${statusTxt}</td>
        </tr>
      `;
    }
  });

  const start = startDateVal || 'Semua';
  const end = endDateVal || 'Semua';

  const htmlPdf = `
    <div style="padding: 10px;">
      <div style="text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 15px;">
        <h2 style="margin:0; font-weight: bold;">${escapeHtml(shopInfo.shopName)}</h2>
        <div style="font-size: 12px;">${escapeHtml(shopInfo.address)} | Telp: ${escapeHtml(shopInfo.phone)}</div>
        <h4 style="margin: 10px 0 0 0; text-decoration: underline;">LAPORAN DAFTAR TRANSAKSI TERFILTER</h4>
        <div style="font-size: 11px;">Periode: ${escapeHtml(start)} s/d ${escapeHtml(end)}</div>
      </div>

      <table style="width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 15px;">
        <thead>
          <tr style="background-color: #f1f5f9; text-align: left;">
            <th style="border: 1px solid #ccc; padding: 6px;">ID Nota</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Pelanggan</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Tanggal</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Rincian Item</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Total Nota</th>
            <th style="border: 1px solid #ccc; padding: 6px;">Status Bayar</th>
          </tr>
        </thead>
        <tbody>
          ${cleanRowsHtml || '<tr><td colspan="6" style="text-align:center; padding:10px;">Tidak ada data.</td></tr>'}
        </tbody>
        <tfoot>
          <tr style="background-color: #e2e8f0; font-weight: bold; font-size: 12px;">
            <td colspan="4" style="border: 1px solid #ccc; padding: 8px; text-align: right;">JUMLAH TOTAL NOTA:</td>
            <td style="border: 1px solid #ccc; padding: 8px; color: #0284c7;">Rp ${grandTotalNota.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 8px; color: #dc2626;">Sisa Piutang: Rp ${grandTotalSisaPiutang.toLocaleString('id-ID')}</td>
          </tr>
        </tfoot>
      </table>

      <div style="margin-top: 25px; text-align: right; font-size: 10px; color: #666;">Dicetak pada: ${new Date().toLocaleString('id-ID')}</div>
    </div>
  `;

  document.getElementById('pdfKasReportArea').innerHTML = htmlPdf;
  document.body.classList.remove('print-mode-thermal');
  document.body.classList.add('print-mode-pdf');

  setTimeout(() => {
    window.print();
    document.body.classList.remove('print-mode-pdf');
  }, 150);
}

function cetakLaporanBulananPDF() {
  const monthInput = document.getElementById('monthlyFilterMonth');
  const selectedMonth = monthInput ? monthInput.value : '';

  const cashFlowList = (cachedReportData && cachedReportData.cashFlowList) ? cachedReportData.cashFlowList : [];
  let mapDaily = {};

  cashFlowList.forEach(cf => {
    if (!cf.date) return;
    const dateOnly = String(cf.date).substring(0, 10);
    const monthOnly = dateOnly.substring(0, 7);

    if (monthOnly === selectedMonth) {
      if (!mapDaily[dateOnly]) mapDaily[dateOnly] = { cash: 0, transfer: 0, qris: 0, masuk: 0, keluar: 0 };
      const amount = parseFloat(cf.amount) || 0;
      
      if (cf.type === 'Masuk') {
        mapDaily[dateOnly].masuk += amount;
        const m = (cf.method || 'Cash').toLowerCase();
        if (m === 'cash' || m === 'tunai') mapDaily[dateOnly].cash += amount;
        else if (m === 'transfer') mapDaily[dateOnly].transfer += amount;
        else if (m === 'qris') mapDaily[dateOnly].qris += amount;
        else mapDaily[dateOnly].cash += amount;
      } else if (cf.type === 'Keluar' || cf.type === 'Pengeluaran') {
        mapDaily[dateOnly].keluar += amount;
      }
    }
  });

  const sortedDates = Object.keys(mapDaily).sort();
  let rowsHtml = '';
  let grandCash = 0, grandTransfer = 0, grandQris = 0;
  let grandMasuk = 0, grandKeluar = 0;
  let no = 1;

  sortedDates.forEach(dateStr => {
    const cash = mapDaily[dateStr].cash;
    const transfer = mapDaily[dateStr].transfer;
    const qris = mapDaily[dateStr].qris;
    const masuk = mapDaily[dateStr].masuk;
    const keluar = mapDaily[dateStr].keluar;
    const nett = masuk - keluar;

    grandCash += cash;
    grandTransfer += transfer;
    grandQris += qris;
    grandMasuk += masuk;
    grandKeluar += keluar;

    rowsHtml += `
      <tr>
        <td style="border: 1px solid #ccc; padding: 3px; text-align: center;">${no++}</td>
        <td style="border: 1px solid #ccc; padding: 3px;"><strong>${escapeHtml(dateStr)}</strong></td>
        <td style="border: 1px solid #ccc; padding: 3px; text-align: right; color: #16a34a;">Rp ${cash.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 3px; text-align: right; color: #2563eb;">Rp ${transfer.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 3px; text-align: right; color: #d97706;">Rp ${qris.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 3px; text-align: right; color: #16a34a; font-weight: bold;">Rp ${masuk.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 3px; text-align: right; color: #dc2626; font-weight: bold;">Rp ${keluar.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 3px; text-align: right; font-weight: bold;">Rp ${nett.toLocaleString('id-ID')}</td>
      </tr>
    `;
  });

  const grandNett = grandMasuk - grandKeluar;

  const htmlPdf = `
    <div style="padding: 0; font-family: Arial, sans-serif;">
      <div style="text-align: center; border-bottom: 2px solid #000; padding-bottom: 5px; margin-bottom: 10px;">
        <h2 style="margin:0; font-weight: bold; font-size: 16px;">${escapeHtml(shopInfo.shopName || 'TEST APLIKASI 2027')}</h2>
        <div style="font-size: 10px;">${escapeHtml(shopInfo.address || '-')} | Telp: ${escapeHtml(shopInfo.phone || '-')}</div>
        <h4 style="margin: 5px 0 0 0; text-decoration: underline; font-size: 14px;">LAPORAN MUTASI KAS BULANAN (PER HARI)</h4>
        <div style="font-size: 10px;">Periode Bulan: <strong>${escapeHtml(selectedMonth)}</strong></div>
      </div>

      <table style="width: 100%; border-collapse: collapse; font-size: 8.5px; margin-bottom: 10px;">
        <thead>
          <tr style="background-color: #f1f5f9; text-align: left;">
            <th style="border: 1px solid #ccc; padding: 4px; text-align: center; width: 25px;">No</th>
            <th style="border: 1px solid #ccc; padding: 4px;">Tanggal</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Cash</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Transfer</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">QRIS</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Total Masuk</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Total Keluar</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Saldo Nett</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="8" style="text-align:center; padding:10px;">Tidak ada data pada bulan ini.</td></tr>'}
        </tbody>
        <tfoot>
          <tr style="background-color: #e2e8f0; font-weight: bold; font-size: 9px;">
            <td colspan="2" style="border: 1px solid #ccc; padding: 4px; text-align: right;">TOTAL:</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #16a34a;">Rp ${grandCash.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #2563eb;">Rp ${grandTransfer.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #d97706;">Rp ${grandQris.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #16a34a;">Rp ${grandMasuk.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #dc2626;">Rp ${grandKeluar.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #0284c7;">Rp ${grandNett.toLocaleString('id-ID')}</td>
          </tr>
        </tfoot>
      </table>

      <div style="margin-top: 15px; display: flex; justify-content: space-between; font-size: 9px;">
        <div style="text-align:center; width: 150px;">
          <div>Pemilik Toko</div>
          <br><br>
          <div>( ............................ )</div>
        </div>
        <div style="text-align:center; width: 150px;">
          <div>Kasir / Admin</div>
          <br><br>
          <div>( ............................ )</div>
        </div>
      </div>

      <div style="margin-top: 10px; text-align: right; font-size: 8px; color: #666;">Dicetak pada: ${new Date().toLocaleString('id-ID')}</div>
    </div>
  `;

  document.getElementById('pdfKasReportArea').innerHTML = htmlPdf;
  document.body.classList.remove('print-mode-thermal');
  document.body.classList.add('print-mode-pdf');

  setTimeout(() => {
    window.print();
    document.body.classList.remove('print-mode-pdf');
  }, 150);
}

// ==================== LAPORAN TAHUNAN (PER BULAN) ====================
const NAMA_BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function populateYearlyFilterOptions() {
  const sel = document.getElementById('yearlyFilterYear');
  if (!sel) return;
  const currentYear = String(new Date().getFullYear());
  const years = new Set([currentYear]);

  ((cachedReportData && cachedReportData.cashFlowList) || []).forEach(cf => {
    if (cf.date) {
      const y = String(cf.date).substring(0, 4);
      if (/^\d{4}$/.test(y)) years.add(y);
    }
  });

  const sortedYears = Array.from(years).sort().reverse();
  const prevVal = sel.value;
  sel.innerHTML = sortedYears.map(y => `<option value="${y}">${y}</option>`).join('');
  sel.value = sortedYears.includes(prevVal) ? prevVal : currentYear;
}

function toggleMonthlyYearlyMode() {
  const mode = document.getElementById('reportPeriodMode')?.value || 'monthly';
  const isYearly = mode === 'yearly';

  document.getElementById('wrapFilterMonth')?.classList.toggle('d-none', isYearly);
  document.getElementById('wrapFilterYear')?.classList.toggle('d-none', !isYearly);

  const th = document.getElementById('thMonthlyYearlyPeriod');
  const lblIn = document.getElementById('lblMonthlyTotalIn');
  const lblOut = document.getElementById('lblMonthlyTotalOut');

  if (th) th.innerText = isYearly ? 'Bulan' : 'Tanggal';
  if (lblIn) lblIn.innerText = isYearly ? 'Total Masuk Tahun Ini' : 'Total Masuk Bulan Ini';
  if (lblOut) lblOut.innerText = isYearly ? 'Total Keluar Tahun Ini' : 'Total Keluar Bulan Ini';

  if (isYearly) {
    populateYearlyFilterOptions();
    renderYearlyReportTab();
  } else {
    renderMonthlyDailyReportTab();
  }
}

function renderYearlyReportTab() {
  const yearSel = document.getElementById('yearlyFilterYear');
  const selectedYear = (yearSel && yearSel.value) ? yearSel.value : String(new Date().getFullYear());
  const cashFlowList = (cachedReportData && cachedReportData.cashFlowList) ? cachedReportData.cashFlowList : [];

  const mapMonths = {};
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    mapMonths[mm] = { cash: 0, transfer: 0, qris: 0, masuk: 0, keluar: 0 };
  }

  cashFlowList.forEach(cf => {
    if (!cf.date) return;
    const dateStr = String(cf.date);
    if (dateStr.substring(0, 4) !== selectedYear) return;
    const mm = dateStr.substring(5, 7);
    if (!mapMonths[mm]) return;

    const amount = parseFloat(cf.amount) || 0;
    if (cf.type === 'Masuk') {
      mapMonths[mm].masuk += amount;
      const m = (cf.method || 'Cash').toLowerCase();
      if (m === 'cash' || m === 'tunai') mapMonths[mm].cash += amount;
      else if (m === 'transfer') mapMonths[mm].transfer += amount;
      else if (m === 'qris') mapMonths[mm].qris += amount;
      else mapMonths[mm].cash += amount;
    } else if (cf.type === 'Keluar' || cf.type === 'Pengeluaran') {
      mapMonths[mm].keluar += amount;
    }
  });

  let rowsHtml = '', grandMasuk = 0, grandKeluar = 0;
  for (let i = 0; i < 12; i++) {
    const mm = String(i + 1).padStart(2, '0');
    const { cash, transfer, qris, masuk, keluar } = mapMonths[mm];
    const nett = masuk - keluar;
    grandMasuk += masuk;
    grandKeluar += keluar;

    rowsHtml += `
      <tr>
        <td>${i + 1}</td>
        <td><strong>${NAMA_BULAN_ID[i]} ${selectedYear}</strong></td>
        <td class="text-end text-success">Rp ${cash.toLocaleString('id-ID')}</td>
        <td class="text-end text-primary">Rp ${transfer.toLocaleString('id-ID')}</td>
        <td class="text-end text-warning">Rp ${qris.toLocaleString('id-ID')}</td>
        <td class="text-end text-success fw-bold">Rp ${masuk.toLocaleString('id-ID')}</td>
        <td class="text-end text-danger fw-bold">Rp ${keluar.toLocaleString('id-ID')}</td>
        <td class="text-end fw-bold ${nett >= 0 ? 'text-primary' : 'text-danger'}">Rp ${nett.toLocaleString('id-ID')}</td>
      </tr>`;
  }

  const bodyEl = document.getElementById('monthlyReportTableBody');
  if (bodyEl) bodyEl.innerHTML = rowsHtml;

  if (document.getElementById('repMonthlyTotalIn')) document.getElementById('repMonthlyTotalIn').innerText = "Rp " + grandMasuk.toLocaleString('id-ID');
  if (document.getElementById('repMonthlyTotalOut')) document.getElementById('repMonthlyTotalOut').innerText = "Rp " + grandKeluar.toLocaleString('id-ID');
  if (document.getElementById('repMonthlyNetBalance')) document.getElementById('repMonthlyNetBalance').innerText = "Rp " + (grandMasuk - grandKeluar).toLocaleString('id-ID');
}

function cetakLaporanBulananAtauTahunanPDF() {
  const mode = document.getElementById('reportPeriodMode')?.value || 'monthly';
  if (mode === 'yearly') cetakLaporanTahunanPDF();
  else cetakLaporanBulananPDF();
}

function cetakLaporanTahunanPDF() {
  const yearSel = document.getElementById('yearlyFilterYear');
  const selectedYear = (yearSel && yearSel.value) ? yearSel.value : String(new Date().getFullYear());
  const cashFlowList = (cachedReportData && cachedReportData.cashFlowList) ? cachedReportData.cashFlowList : [];

  const mapMonths = {};
  for (let m = 1; m <= 12; m++) {
    mapMonths[String(m).padStart(2, '0')] = { cash: 0, transfer: 0, qris: 0, masuk: 0, keluar: 0 };
  }

  cashFlowList.forEach(cf => {
    if (!cf.date) return;
    const dateStr = String(cf.date);
    if (dateStr.substring(0, 4) !== selectedYear) return;
    const mm = dateStr.substring(5, 7);
    if (!mapMonths[mm]) return;

    const amount = parseFloat(cf.amount) || 0;
    if (cf.type === 'Masuk') {
      mapMonths[mm].masuk += amount;
      const m = (cf.method || 'Cash').toLowerCase();
      if (m === 'cash' || m === 'tunai') mapMonths[mm].cash += amount;
      else if (m === 'transfer') mapMonths[mm].transfer += amount;
      else if (m === 'qris') mapMonths[mm].qris += amount;
      else mapMonths[mm].cash += amount;
    } else if (cf.type === 'Keluar' || cf.type === 'Pengeluaran') {
      mapMonths[mm].keluar += amount;
    }
  });

  let rowsHtml = '';
  let grandCash = 0, grandTransfer = 0, grandQris = 0, grandMasuk = 0, grandKeluar = 0;

  for (let i = 0; i < 12; i++) {
    const mm = String(i + 1).padStart(2, '0');
    const { cash, transfer, qris, masuk, keluar } = mapMonths[mm];
    const nett = masuk - keluar;

    grandCash += cash;
    grandTransfer += transfer;
    grandQris += qris;
    grandMasuk += masuk;
    grandKeluar += keluar;

    rowsHtml += `
      <tr>
        <td style="border: 1px solid #ccc; padding: 4px; text-align: center;">${i + 1}</td>
        <td style="border: 1px solid #ccc; padding: 4px;"><strong>${NAMA_BULAN_ID[i]} ${selectedYear}</strong></td>
        <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #16a34a;">Rp ${cash.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #2563eb;">Rp ${transfer.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #d97706;">Rp ${qris.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #16a34a; font-weight: bold;">Rp ${masuk.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #dc2626; font-weight: bold;">Rp ${keluar.toLocaleString('id-ID')}</td>
        <td style="border: 1px solid #ccc; padding: 4px; text-align: right; font-weight: bold;">Rp ${nett.toLocaleString('id-ID')}</td>
      </tr>
    `;
  }

  const grandNett = grandMasuk - grandKeluar;

  const htmlPdf = `
    <div style="padding: 0; font-family: Arial, sans-serif;">
      <div style="text-align: center; border-bottom: 2px solid #000; padding-bottom: 5px; margin-bottom: 10px;">
        <h2 style="margin:0; font-weight: bold; font-size: 16px;">${escapeHtml(shopInfo.shopName || 'TEST APLIKASI 2027')}</h2>
        <div style="font-size: 10px;">${escapeHtml(shopInfo.address || '-')} | Telp: ${escapeHtml(shopInfo.phone || '-')}</div>
        <h4 style="margin: 5px 0 0 0; text-decoration: underline; font-size: 14px;">LAPORAN MUTASI KAS TAHUNAN (PER BULAN)</h4>
        <div style="font-size: 10px;">Periode Tahun: <strong>${escapeHtml(selectedYear)}</strong></div>
      </div>

      <table style="width: 100%; border-collapse: collapse; font-size: 9px; margin-bottom: 10px;">
        <thead>
          <tr style="background-color: #f1f5f9; text-align: left;">
            <th style="border: 1px solid #ccc; padding: 4px; text-align: center; width: 25px;">No</th>
            <th style="border: 1px solid #ccc; padding: 4px;">Bulan</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Cash</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Transfer</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">QRIS</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Total Masuk</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Total Keluar</th>
            <th style="border: 1px solid #ccc; padding: 4px; text-align: right;">Saldo Nett</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr style="background-color: #e2e8f0; font-weight: bold; font-size: 9.5px;">
            <td colspan="2" style="border: 1px solid #ccc; padding: 4px; text-align: right;">TOTAL:</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #16a34a;">Rp ${grandCash.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #2563eb;">Rp ${grandTransfer.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #d97706;">Rp ${grandQris.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #16a34a;">Rp ${grandMasuk.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #dc2626;">Rp ${grandKeluar.toLocaleString('id-ID')}</td>
            <td style="border: 1px solid #ccc; padding: 4px; text-align: right; color: #0284c7;">Rp ${grandNett.toLocaleString('id-ID')}</td>
          </tr>
        </tfoot>
      </table>

      <div style="margin-top: 15px; display: flex; justify-content: space-between; font-size: 9px;">
        <div style="text-align:center; width: 150px;">
          <div>Pemilik Toko</div>
          <br><br>
          <div>( ............................ )</div>
        </div>
        <div style="text-align:center; width: 150px;">
          <div>Kasir / Admin</div>
          <br><br>
          <div>( ............................ )</div>
        </div>
      </div>

      <div style="margin-top: 10px; text-align: right; font-size: 8px; color: #666;">Dicetak pada: ${new Date().toLocaleString('id-ID')}</div>
    </div>
  `;

  document.getElementById('pdfKasReportArea').innerHTML = htmlPdf;
  document.body.classList.remove('print-mode-thermal');
  document.body.classList.add('print-mode-pdf');

  setTimeout(() => {
    window.print();
    document.body.classList.remove('print-mode-pdf');
  }, 150);
}

function resetMonthlyFilter() {
  const mode = document.getElementById('reportPeriodMode')?.value || 'monthly';
  const now = new Date();
  if (mode === 'yearly') {
    const sel = document.getElementById('yearlyFilterYear');
    if (sel) sel.value = String(now.getFullYear());
    renderYearlyReportTab();
  } else {
    if (document.getElementById('monthlyFilterMonth')) {
      document.getElementById('monthlyFilterMonth').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }
    renderMonthlyDailyReportTab();
  }
}


// ==================== LOG AKTIVITAS (ADMIN) ====================
function loadAuditLog() {
  const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
  if (!isAdminRole(currentUser.role)) return alert("Akses Ditolak! Hanya Admin.");

  const body = document.getElementById('auditLogBody');
  if (body) body.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-3">Memuat...</td></tr>';

  apiFetch('/getAuditLog')
    .then(res => res.json())
    .then(js => {
      if (!body) return;
      if (!js.logs) {
        body.innerHTML = `<tr><td colspan="5" class="text-center text-danger">${escapeHtml(js.message || 'Gagal memuat log.')}</td></tr>`;
        return;
      }
      if (js.logs.length === 0) {
        body.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-3">Belum ada aktivitas tercatat.</td></tr>';
        return;
      }
      body.innerHTML = js.logs.map(l => `
        <tr>
          <td class="small">${escapeHtml(l.createdAt)}</td>
          <td>${escapeHtml(l.actor)}</td>
          <td><span class="badge bg-secondary">${escapeHtml(l.action)}</span></td>
          <td class="small">${escapeHtml(l.targetId)}</td>
          <td class="small">${escapeHtml(l.detail)}</td>
        </tr>`).join('');
    })
    .catch(() => {
      if (body) body.innerHTML = '<tr><td colspan="5" class="text-center text-danger">Gagal memuat log. Periksa koneksi.</td></tr>';
    });
}


// ==================== SORT TABEL LAPORAN ====================
function parseSortValue(text) {
  const t = String(text || '').trim();
  const numStr = t.replace(/Rp|\s/g, '').replace(/\./g, '').replace(',', '.');
  if (t !== '' && /^-?\d+(\.\d+)?$/.test(numStr)) return { num: true, v: parseFloat(numStr) };
  return { num: false, v: t.toLowerCase() };
}

function sortTableBy(table, colIdx, asc) {
  const tbody = table.tBodies[0];
  if (!tbody) return;
  const rows = Array.from(tbody.rows);
  const placeholders = rows.filter(r => r.cells.length === 1 && r.cells[0].colSpan > 1);
  const dataRows = rows.filter(r => !placeholders.includes(r));
  dataRows.sort((ra, rb) => {
    const a = parseSortValue(ra.cells[colIdx] ? ra.cells[colIdx].innerText : '');
    const b = parseSortValue(rb.cells[colIdx] ? rb.cells[colIdx].innerText : '');
    let cmp;
    if (a.num && b.num) cmp = a.v - b.v;
    else cmp = String(a.v).localeCompare(String(b.v), 'id', { numeric: true });
    return asc ? cmp : -cmp;
  });
  dataRows.forEach(r => tbody.appendChild(r));
  placeholders.forEach(r => tbody.appendChild(r));
}

function setupSortableTables() {
  document.querySelectorAll('#laporan-tab table, #pengeluaran-tab table').forEach(table => {
    const ths = table.querySelectorAll('thead th');
    ths.forEach((th, idx) => {
      if (th.colSpan > 1) return;
      th.classList.add('sort-th');
      th.addEventListener('click', () => {
        const asc = th.dataset.sort !== 'asc';
        ths.forEach(x => delete x.dataset.sort);
        th.dataset.sort = asc ? 'asc' : 'desc';
        sortTableBy(table, idx, asc);
      });
    });
  });
}
document.addEventListener('DOMContentLoaded', setupSortableTables);


// ==================== BRANDING: NAMA APLIKASI & FAVICON ====================
function applyBranding(s) {
  if (!s) return;
  const title = String(s.appTitle || s.shopName || '').trim();
  if (title) {
    document.title = title;
    const loginTitle = document.getElementById('loginAppTitle');
    if (loginTitle) loginTitle.innerText = title;
  }
  const fav = String(s.faviconUrl || '').trim();
  if (fav && /^https?:\/\//i.test(fav)) {
    let link = document.querySelector("link[rel='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = fav;
  }
}

// Halaman login belum punya sesi, jadi branding diambil dari endpoint publik
function loadBrandingPublic() {
  fetch(`${API_BASE}/getShopSettings`)
    .then(r => r.json())
    .then(s => applyBranding(s))
    .catch(() => {});
}
document.addEventListener('DOMContentLoaded', loadBrandingPublic);

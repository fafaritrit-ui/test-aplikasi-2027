-- Schema D1 untuk APLIKASI PRINTING 2027
-- Disimpulkan dari query di worker/worker.txt

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL,
  createdAt TEXT
);

CREATE TABLE IF NOT EXISTS category (
  Category TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'Umum',
  price REAL DEFAULT 0,
  resellerPrice REAL DEFAULT 0,
  calculationMethod TEXT DEFAULT 'satuan'
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  type TEXT DEFAULT 'Umum'
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customerName TEXT,
  createdAt TEXT,
  items TEXT,
  totalCost REAL DEFAULT 0,
  paidAmount REAL DEFAULT 0,
  paymentStatus TEXT,
  paymentMethod TEXT,
  updatedAt TEXT,
  jenis TEXT,
  status TEXT,
  input TEXT,
  Paidhistory TEXT,
  pembulatan REAL DEFAULT 0,
  Diskon REAL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS order_details (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_order TEXT NOT NULL,
  nama_produk TEXT,
  kategori TEXT,
  panjang REAL DEFAULT 0,
  lebar REAL DEFAULT 0,
  qty REAL DEFAULT 1,
  total_m2 REAL DEFAULT 0,
  harga_satuan REAL DEFAULT 0,
  subtotal REAL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id_payment TEXT PRIMARY KEY,
  tanggal TEXT,
  id_order TEXT NOT NULL,
  nama_pelanggan TEXT,
  jumlah_bayar REAL DEFAULT 0,
  metode_bayar TEXT,
  jenis_pembayaran TEXT
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  description TEXT,
  cost REAL DEFAULT 0,
  createdAt TEXT,
  createdBy TEXT
);

CREATE INDEX IF NOT EXISTS idx_orders_createdAt ON orders(createdAt);
CREATE INDEX IF NOT EXISTS idx_payments_tanggal ON payments(tanggal);
CREATE INDEX IF NOT EXISTS idx_payments_id_order ON payments(id_order);
CREATE INDEX IF NOT EXISTS idx_order_details_id_order ON order_details(id_order);
CREATE INDEX IF NOT EXISTS idx_expenses_createdAt ON expenses(createdAt);

-- ===== Tambahan keamanan (revisi) =====
-- Penghitung percobaan login gagal dan kunci sementara
CREATE TABLE IF NOT EXISTS login_attempts (
  username TEXT PRIMARY KEY,
  failCount INTEGER DEFAULT 0,
  lockedUntil INTEGER DEFAULT 0
);

-- Jejak audit: siapa melakukan apa dan kapan
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT,
  action TEXT,
  targetId TEXT,
  detail TEXT,
  createdAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_createdAt ON audit_log(createdAt);

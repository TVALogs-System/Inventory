/**
 * ============================================================================
 *  TVA System — Code.gs  (Google Apps Script · Web App)
 *  Lưu dữ liệu hệ thống kho vào Google Sheet + lưu file (phiếu, XNT, billing, sao lưu) vào Google Drive.
 *  Phiên bản 3: có lệnh 'boot' (tải 1 lượt), ghi theo từng dòng thay đổi (nhanh), bảng tổng GiaoDich_TatCa,
 *  tách tab theo khách hàng, sao lưu JSON vào Drive.
 *
 *  CÁCH TRIỂN KHAI (làm 1 lần):
 *   1. Tạo các Google Sheet (hoặc dùng chung 1 file) → copy ID điền vào CONFIG.SHEET_IDS.
 *   2. Tạo thư mục "TVA System" trên Drive → copy ID điền vào CONFIG.ROOT_FOLDER_ID.
 *   3. Điền mật khẩu admin ban đầu vào CONFIG.INIT_ADMIN.pass.
 *   4. Chọn hàm  setup  → Chạy (cấp quyền Sheets + Drive) → tạo sheet con, thư mục, tài khoản admin, lịch dọn lệnh.
 *   5. Triển khai → Ứng dụng web → Thực thi bằng: Tôi · Người có quyền truy cập: Bất kỳ ai → copy URL (/exec)
 *      → dán vào CLOUD_URL ở đầu file HTML.
 *   6. Sửa code → phải "Triển khai → Quản lý bản triển khai → Chỉnh sửa → Phiên bản mới".
 *
 *  BẢO MẬT: Web App công khai nhưng MỌI thao tác dữ liệu đều cần token đăng nhập (ký HMAC, hết hạn sau
 *  SESSION_HOURS). Mật khẩu chỉ lưu dạng băm (salt + 1500 vòng SHA-256), không lưu mật khẩu thật.
 * ============================================================================
 */
const CONFIG = {
  /* Bảng 1..5: mỗi "Bảng" là 1 Google Sheet. Có thể điền CÙNG 1 ID cho cả 5 (mỗi bảng tự tạo các sheet con riêng).
     B1: hệ thống · nhân sự · tài khoản · phân quyền
     B2: khách hàng · sản phẩm · danh mục · vị trí · biểu phí billing
     B3: chấm công · đảo chuyển hàng · số điện · kế hoạch (sheet KeHoach)
     B4: lệnh nhập · chi tiết nhập · lệnh xuất · chi tiết xuất · giao dịch khác
     B5: tồn kho hiện tại (bản ghi nhanh)
     ARCHIVE: dữ liệu nhập/xuất cũ đã tách (để trống = dùng B4)                                            */
  SHEET_IDS: { B1: '1gtApe10fC6f67siBhJ3hH8pmXPEUJ0APZwwib_9ky7A', B2: '1NyAJRg7jERzqzn8xfG_SmfVp_cb3-GGT5E30LpvXsaQ', B3: '1_Os6dWK4BPxPWfU2BLdAhREeJBvKhAsL5YUNv8o-NIc', B4: '1YIzk3vqJTtMc-tv11hTkBNi6K8O1RnzkazgsjyhbtsU', B5: '1Zx4Qh-PKZk8vJzNAAz2kDP7E66Hd8L2Zqy_FRKZek0o', ARCHIVE: '1G9uOswh2LxfoN5DtI7Z1NDPYSyZFngzpigagMxNTFKw' },

  /* Thư mục gốc "TVA System". Bên trong tự tạo: Lệnh · Phiếu · XNT · Billing.
     Nếu muốn dùng thư mục có sẵn cho từng loại, điền ID vào FOLDER_IDS (để trống = tự tạo trong ROOT).        */
  ROOT_FOLDER_ID: '1sXLhFDpuou65qM8Xf9DfOcofYXVKecQy',
  FOLDER_IDS: { LENH: '', PHIEU: '', XNT: '', BILLING: '', BACKUP: '' },

  LENH_KEEP_DAYS: 15,          // tự xóa file trong thư mục Lệnh sau N ngày
  BACKUP_KEEP: 40,             // giữ tối đa N file sao lưu mới nhất trong thư mục "Sao lưu"
  INIT_ADMIN: { user: 'admin', pass: '' },
  SESSION_HOURS: 12,
  ALLOW_SELF_RESET: false,     // false = KHÔNG có chức năng tự đổi/quên mật khẩu; Admin đổi trong hệ thống rồi báo lại người dùng
  ALLOW_ADMIN_SELF_RESET: false, // false = tài khoản admin KHÔNG được đặt lại mật khẩu bằng cách này
  MAX_FAIL: 8,                 // sai mật khẩu liên tiếp → khóa 10 phút theo tên đăng nhập
  MAINT_STALE_MS: 60000        // bảo trì tự hết nếu không còn "nhịp tim" từ máy admin
};

/* ---- khóa dữ liệu ↔ bảng ---- */
const KEYMAP = {
  tva_bcfg: 'B1', tva_otcfg: 'B1', tva_wh: 'B1', tva_tpl: 'B1', tva_emp: 'B1', tva_acct: 'B1', tva_users: 'B1',
  tva_ncc: 'B2', tva_cust: 'B2', tva_prod: 'B2', tva_loc: 'B2', tva_locdef: 'B2', tva_locbad: 'B2', tva_quote: 'B2', tva_billin: 'B2',
  tva_att: 'B3', tva_turn: 'B3', tva_elec: 'B3', tva_plan: 'B3',
  tva_data: 'B4', tva_tx: 'B4', tva_imports: 'B4',
  tva_stock: 'B5'
};
const TABNAME = {
  tva_bcfg: 'HT_CongTy', tva_otcfg: 'HT_TangCa', tva_wh: 'HT_Kho', tva_tpl: 'HT_FormMau', tva_emp: 'NhanSu',
  tva_ncc: 'KhachHang', tva_cust: 'KH_CaiDat', tva_prod: 'SanPham', tva_loc: 'ViTri', tva_locdef: 'ViTri_MacDinh', tva_locbad: 'ViTri_HangLoi',
  tva_quote: 'BieuPhi_BaoGia', tva_billin: 'Billing_NhapTay',
  tva_att: 'ChamCong', tva_turn: 'DaoChuyenHang', tva_elec: 'SoDien', tva_plan: 'KeHoach',
  tva_tx: 'GiaoDichKhac', tva_imports: 'LichSuNhapTon', tva_stock: 'TonKhoHienTai'
};
const DATA_TABS = { nhap: ['LenhNhap', 'ChiTietNhap'], xuat: ['LenhXuat', 'ChiTietXuat'] };
const ACCT_TAB = 'TaiKhoan', LOG_TAB = 'NhatKy', ARCH_INDEX = 'LuuTru_DanhMuc';
/* quyền ghi của tài khoản người dùng (admin ghi được tất cả; tva_acct / tva_users chỉ admin) */
const NEED_EDIT = {
  B1: ['Thiết lập mục khác'],
  B2: ['Thiết lập khách hàng', 'Thiết lập sản phẩm', 'Thiết lập vị trí', 'Thiết lập billing', 'Thiết lập nhập kho', 'Thiết lập xuất kho'],
  B3: ['Bảng công', 'Thiết lập mục khác'],
  B4: ['Nhập kho', 'Xuất kho', 'Giao dịch khác', 'Thiết lập nhập kho', 'Thiết lập xuất kho'],
  B5: ['Nhập kho', 'Xuất kho', 'Giao dịch khác', 'Tồn kho']
};
/* quyền ghi bổ sung theo từng khóa (ngoài NEED_EDIT của bảng): vd nhân viên Nhập kho được "Thêm mã mới" vào danh mục sản phẩm */
const KEY_EXTRA = {
  tva_prod: ['Nhập kho', 'Xuất kho'],
  tva_loc: ['Nhập kho', 'Xuất kho', 'Giao dịch khác'],
  tva_billin: ['Billing'], tva_quote: ['Billing'], tva_cust: ['Billing'], tva_elec: ['Billing'],
  tva_plan: ['Kế hoạch', 'Duyệt tăng ca']
};
const CHUNK = 40000;       // 1 ô Google Sheet tối đa 50.000 ký tự
const PBKDF_ROUNDS = 1500;

/* ============================== ROUTER ============================== */
function doGet(e) { return handle_((e && e.parameter) || {}); }
function doPost(e) {
  var p;
  try { p = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, err: 'Dữ liệu gửi lên không hợp lệ' }); }
  return handle_(p);
}
function handle_(p) {
  try {
    var a = p.action;
    if (a === 'health') return json_({ ok: true, t: Date.now(), ready: isSetup_() });
    if (a === 'login') return json_(login_(p));
    if (a === 'resetPw') return json_(resetPw_(p));
    var s = auth_(p.token);
    switch (a) {
      case 'ping': return json_(ping_(s, p));
      case 'pull': return json_(pull_(s, p));
      case 'boot': return json_(boot_(s, p));
      case 'push': return json_(push_(s, p));
      case 'maint': return json_(maint_(s, p));
      case 'upload': return json_(upload_(s, p));
      case 'folder': return json_(folder_(s, p));
      case 'archPut': return json_(archPut_(s, p));
      case 'archList': return json_(archList_(s));
      case 'archGet': return json_(archGet_(s, p));
      case 'archDel': return json_(archDel_(s, p));
      case 'status': return json_(status_(s));
      case 'filesSync': return json_({ ok: true, done: [], errs: [], remaining: 0 });
      case 'backupNow': return json_(backupNow_(s));
      case 'exportSheet': return json_(exportSheet_(s));
      case 'logout': return json_({ ok: true });
      default: return json_({ ok: false, err: 'Hành động không hợp lệ: ' + a });
    }
  } catch (err) {
    return json_({ ok: false, err: String(err && err.message || err), code: (err && err.code) || '' });
  }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(msg, code) { var e = new Error(msg); e.code = code || ''; throw e; }

/* ============================== SETUP ============================== */
function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('secret')) props.setProperty('secret', Utilities.getUuid() + Utilities.getUuid());
  ['B1', 'B2', 'B3', 'B4', 'B5'].forEach(function (t) { ssOf_(t); });           // kiểm tra ID mở được
  var acc = sheet_(ssOf_('B1'), ACCT_TAB);
  if (acc.getLastRow() < 1) { acc.getRange(1, 1, 1, 7).setValues([['id', 'user', 'role', 'salt', 'hash', 'perm', 'updated']]); }
  if (!CONFIG.INIT_ADMIN.pass || CONFIG.INIT_ADMIN.pass.length < 6) fail_('Điền CONFIG.INIT_ADMIN.pass (từ 6 ký tự) rồi chạy lại setup()');
  var rows = readAccounts_();
  if (!rows.some(function (r) { return r.role === 'admin'; })) {
    var salt = Utilities.getUuid().replace(/-/g, '');
    rows.push({ id: 'admin', user: CONFIG.INIT_ADMIN.user, role: 'admin', salt: salt, hash: hash_(CONFIG.INIT_ADMIN.pass, salt), perm: '{}', updated: Date.now() });
    writeAccounts_(rows);
  }
  sheet_(ssOf_('B1'), LOG_TAB);
  ['LENH', 'PHIEU', 'XNT', 'BILLING', 'BACKUP'].forEach(function (k) { top_(k); });       // tạo thư mục
  folderPath_(top_('PHIEU'), ['Phiếu nhập']); folderPath_(top_('PHIEU'), ['Phiếu xuất']);
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cleanupLenh') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('cleanupLenh').timeBased().everyDays(1).atHour(2).create();
  Logger.log('Setup xong. Admin: ' + CONFIG.INIT_ADMIN.user + '. Hãy XÓA mật khẩu khỏi CONFIG.INIT_ADMIN.pass sau khi chạy.');
}
/* ============================================================================
   KHÔI PHỤC MẬT KHẨU ADMIN (khi admin quên): chỉ người sở hữu / sửa được script này mới chạy được.
   Cách làm: 1) điền mật khẩu mới (từ 6 ký tự) vào CONFIG.INIT_ADMIN.pass  2) chọn hàm resetAdminPassword → Chạy
             3) XÓA mật khẩu khỏi CONFIG.INIT_ADMIN.pass và lưu lại. (Không cần triển khai lại.)
   ============================================================================ */
function resetAdminPassword() {
  var pw = String(CONFIG.INIT_ADMIN.pass || '');
  if (pw.length < 6) fail_('Điền mật khẩu mới (từ 6 ký tự) vào CONFIG.INIT_ADMIN.pass rồi chạy lại');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var rows = readAccounts_(), ad = rows.filter(function (r) { return r.role === 'admin'; })[0];
    if (!ad) fail_('Chưa có tài khoản admin — hãy chạy setup()');
    ad.salt = Utilities.getUuid().replace(/-/g, ''); ad.hash = hash_(pw, ad.salt); ad.updated = Date.now();
    writeAccounts_(rows);
    CacheService.getScriptCache().remove(failKey_(ad.user));                          // gỡ khóa đăng nhập sai nhiều lần
    PropertiesService.getScriptProperties().setProperty('secret', Utilities.getUuid() + Utilities.getUuid()); // đăng xuất mọi phiên đang mở
    log_(ad.user, 'khôi phục mật khẩu admin (chạy trong Apps Script)');
  } finally { lock.releaseLock(); }
  Logger.log('Đã đặt lại mật khẩu cho "' + ad.user + '". Hãy XÓA mật khẩu khỏi CONFIG.INIT_ADMIN.pass rồi lưu lại.');
}
function isSetup_() { try { return !!PropertiesService.getScriptProperties().getProperty('secret') && readAccounts_().length > 0; } catch (e) { return false; } }

/* ============================== SHEET HELPERS ============================== */
function sheetId_(table) {
  var id = CONFIG.SHEET_IDS[table] || CONFIG.SHEET_IDS.B1 || CONFIG.SHEET_IDS.B2 || CONFIG.SHEET_IDS.B3 || CONFIG.SHEET_IDS.B4 || CONFIG.SHEET_IDS.B5;
  if (!id) fail_('Chưa điền CONFIG.SHEET_IDS.' + table);
  return id;
}
var SS_CACHE_ = {};
function ssOf_(table) { var id = sheetId_(table); return SS_CACHE_[id] || (SS_CACHE_[id] = SpreadsheetApp.openById(id)); }
function archSs_() { var id = CONFIG.SHEET_IDS.ARCHIVE || sheetId_('B4'); return SS_CACHE_[id] || (SS_CACHE_[id] = SpreadsheetApp.openById(id)); }
function sheet_(ss, name) { return ss.getSheetByName(name) || ss.insertSheet(name); }
function ensure_(sh, rows, cols) {
  var mr = sh.getMaxRows(), mc = sh.getMaxColumns();
  if (mr < rows) sh.insertRowsAfter(mr, rows - mr);
  if (mc < cols) sh.insertColumnsAfter(mc, cols - mc);
}
function isObj_(v) { return v && typeof v === 'object' && !Array.isArray(v); }

/* ghi 1 giá trị JSON vào 1 sheet con. Danh sách bản ghi: CHỈ ghi các dòng thay đổi (nhanh); giá trị khác: chia ô 40.000 ký tự */
function writeValue_(ss, tab, value, decorate) {
  var sh = sheet_(ss, tab);
  var recs = Array.isArray(value) && value.every(isObj_) && value.every(function (v) { return JSON.stringify(v).length <= CHUNK; });
  if (recs) {
    var cols = [], seen = {}, sample = value.slice(0, 300);
    sample.forEach(function (r) {
      var d = decorate ? decorate(r) : r;
      Object.keys(d).forEach(function (k) { if (!seen[k] && cols.length < 25 && (d[k] === null || ['string', 'number', 'boolean'].indexOf(typeof d[k]) >= 0)) { seen[k] = 1; cols.push(k); } });
    });
    var head = cols.concat(['_json']), n = value.length, nc = head.length, ji = nc - 1;
    var rowOf = function (r) { var d = decorate ? decorate(r) : r; return cols.map(function (k) { var x = d[k]; return x === null || x === undefined ? '' : String(x); }).concat([JSON.stringify(r)]); };
    var oldN = -1;
    if (sh.getLastRow() >= 1 && sh.getLastColumn() === nc && sh.getRange(1, 1, 1, nc).getValues()[0].join('\u0001') === head.join('\u0001')) oldN = sh.getLastRow() - 1;
    if (oldN < 0) {                       // khác cấu trúc cột → ghi lại toàn bộ
      sh.clearContents();
      ensure_(sh, n + 1, nc);
      sh.getRange(1, 1, 1, nc).setNumberFormat('@').setValues([head]);
      for (var i = 0; i < n; i += 4000) { var part = value.slice(i, i + 4000).map(rowOf); sh.getRange(2 + i, 1, part.length, nc).setNumberFormat('@').setValues(part); }
      sh.setFrozenRows(1);
      return;
    }
    var oldJ = oldN > 0 ? sh.getRange(2, nc, oldN, 1).getValues() : [], newJ = value.map(function (r) { return JSON.stringify(r); });
    ensure_(sh, n + 1, nc);
    var i2 = 0;
    while (i2 < n) {
      if (i2 < oldN && oldJ[i2][0] === newJ[i2]) { i2++; continue; }
      var j = i2; while (j < n && !(j < oldN && oldJ[j][0] === newJ[j])) j++;      // đoạn liên tiếp đã đổi
      var seg = value.slice(i2, j).map(rowOf);
      sh.getRange(2 + i2, 1, seg.length, nc).setNumberFormat('@').setValues(seg);
      i2 = j;
    }
    if (n < oldN) sh.getRange(n + 2, 1, oldN - n, nc).clearContent();
    return;
  }
  var s = JSON.stringify(value === undefined ? null : value), parts = [];
  for (var q = 0; q < s.length; q += CHUNK) parts.push([parts.length + 1, s.substr(q, CHUNK)]);
  if (!parts.length) parts.push([1, 'null']);
  if (sh.getLastRow() === parts.length + 1 && sh.getRange(1, 1).getValue() === '#CHUNK') {     // giống hệt → khỏi ghi
    var cur = sh.getRange(2, 2, parts.length, 1).getValues().map(function (r) { return r[0]; }).join('');
    if (cur === s) return;
  }
  sh.clearContents();
  ensure_(sh, parts.length + 1, 2);
  sh.getRange(1, 1, 1, 2).setNumberFormat('@').setValues([['#CHUNK', 'json']]);
  sh.getRange(2, 1, parts.length, 2).setNumberFormat('@').setValues(parts);
}
function readValue_(ss, tab) {
  var sh = ss.getSheetByName(tab);
  if (!sh || sh.getLastRow() < 1) return undefined;
  var lc = sh.getLastColumn(), head = sh.getRange(1, 1, 1, lc).getValues()[0];
  var ji = head.indexOf('_json');
  if (ji >= 0) {
    var n = sh.getLastRow() - 1;
    if (n < 1) return [];
    return sh.getRange(2, ji + 1, n, 1).getValues().map(function (r) { return JSON.parse(r[0]); });
  }
  if (head[0] === '#CHUNK') {
    var n2 = sh.getLastRow() - 1; if (n2 < 1) return undefined;
    var s = sh.getRange(2, 2, n2, 1).getValues().map(function (r) { return r[0]; }).join('');
    return JSON.parse(s);
  }
  return undefined;
}

/* ============================== VERSION / META ============================== */
function meta_(key) { var s = PropertiesService.getScriptProperties().getProperty('m:' + key); return s ? JSON.parse(s) : { v: 0, by: '', at: 0 }; }
function setMeta_(key, m) { PropertiesService.getScriptProperties().setProperty('m:' + key, JSON.stringify(m)); }
function versions_() {
  var all = PropertiesService.getScriptProperties().getProperties(), out = {};
  Object.keys(KEYMAP).forEach(function (k) { var s = all['m:' + k]; out[k] = s ? JSON.parse(s).v : 0; });
  return out;
}

/* ============================== ĐỌC / GHI DỮ LIỆU ============================== */
function readKey_(key) {
  var t = KEYMAP[key]; if (!t) fail_('Khóa không hợp lệ: ' + key);
  if (key === 'tva_acct') { var ad = readAccounts_().filter(function (r) { return r.role === 'admin'; })[0]; return ad ? { user: ad.user, pass: '' } : undefined; }
  if (key === 'tva_users') return readAccounts_().filter(function (r) { return r.role !== 'admin'; }).map(function (r) { return { id: r.id, user: r.user, perm: safeJson_(r.perm, {}), hp: true }; });
  var ss = ssOf_(t);
  if (key === 'tva_data') {
    var d = {};
    ['nhap', 'xuat'].forEach(function (k) {
      d[k] = { orders: readValue_(ss, DATA_TABS[k][0]) || [], lines: readValue_(ss, DATA_TABS[k][1]) || [] };
    });
    return d;
  }
  if (key === 'tva_stock') { var rows = readValue_(ss, TABNAME[key]); return { asOf: meta_(key).at, rows: rows || [] }; }
  return readValue_(ss, TABNAME[key]);
}
function writeKey_(key, value, who) {
  var t = KEYMAP[key], ss = t ? ssOf_(t) : null;
  if (key === 'tva_acct') return saveAdmin_(value, who);
  if (key === 'tva_users') return saveUsers_(value);
  if (key === 'tva_data') {
    ['nhap', 'xuat'].forEach(function (k) {
      var D = (value && value[k]) || { orders: [], lines: [] }, no = {};
      (D.orders || []).forEach(function (o) { no[o.id] = o.orderNo; });
      writeValue_(ss, DATA_TABS[k][0], D.orders || []);
      writeValue_(ss, DATA_TABS[k][1], D.lines || [], function (l) { var c = { so_lenh: no[l.oid] || '' }; Object.keys(l).forEach(function (x) { c[x] = l[x]; }); return c; });
    });
    return;
  }
  if (key === 'tva_stock') { writeValue_(ss, TABNAME[key], (value && value.rows) || []); return; }
  writeValue_(ss, TABNAME[key], value);
}

function ping_(s, p) {
  var m = getMaint_();
  if (p.beat && m && m.on && m.by === s.user && (!m.sid || m.sid === String(p.sid || ''))) { m.beat = Date.now(); PropertiesService.getScriptProperties().setProperty('maint', JSON.stringify(m)); }
  return { ok: true, vers: versions_(), maint: liveMaint_(m), now: Date.now() };
}
function pull_(s, p) {
  var keys = p.keys || [], out = {}, vers = {};
  keys.forEach(function (k) { out[k] = readKey_(k); vers[k] = meta_(k).v; });
  return { ok: true, data: out, vers: vers, maint: liveMaint_(getMaint_()) };
}
/* boot: 1 lượt duy nhất — chỉ trả dữ liệu khóa đã đổi so với phiên bản máy khách đang giữ */
function boot_(s, p) {
  var keys = p.keys || [], known = p.known || {}, vers = versions_(), out = {};
  keys.forEach(function (k) {
    if (k !== 'tva_acct' && k !== 'tva_users' && known[k] && vers[k] === known[k]) return;
    out[k] = readKey_(k);
  });
  return { ok: true, data: out, vers: vers, maint: liveMaint_(getMaint_()), now: Date.now() };
}
function canWrite_(s, key) {
  if (s.admin) return true;
  if (key === 'tva_acct' || key === 'tva_users') return false;
  var need = (NEED_EDIT[KEYMAP[key]] || []).concat(KEY_EXTRA[key] || []);
  return need.some(function (f) { return s.perm && s.perm[f] === 'edit'; });
}
function push_(s, p) {
  var items = p.items || [], res = [], lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var mt = liveMaint_(getMaint_());
    if (mt && mt.by !== s.user) fail_('Hệ thống đang bảo trì (' + (mt.op || '') + ') — chưa thể lưu', 'MAINT');
    var newToken = '';
    items.forEach(function (it) {
      var key = it.key;
      if (!KEYMAP[key]) { res.push({ key: key, ok: false, err: 'Khóa không hợp lệ' }); return; }
      if (!canWrite_(s, key)) { res.push({ key: key, ok: false, err: 'Tài khoản không có quyền ghi', code: 'PERM' }); return; }
      var cur = meta_(key);
      if (!it.force && key !== 'tva_stock' && it.base !== undefined && it.base !== null && cur.v !== it.base) {
        res.push({ key: key, ok: false, conflict: true, ver: cur.v, by: cur.by, at: cur.at }); return;
      }
      try {
        var r = writeKey_(key, it.value, s.user);
        if (r && r.token) newToken = r.token;
        var m = { v: cur.v + 1, by: s.user, at: Date.now() };
        setMeta_(key, m);
        if (key !== 'tva_stock') log_(s.user, 'ghi ' + key + ' v' + m.v);
        res.push({ key: key, ok: true, ver: m.v });
      } catch (err) { res.push({ key: key, ok: false, err: String(err && err.message || err) }); }
    });
    return { ok: true, results: res, token: newToken || undefined };
  } finally { lock.releaseLock(); }
}
function log_(user, act) {
  try {
    var sh = sheet_(ssOf_('B1'), LOG_TAB), n = sh.getLastRow();
    sh.appendRow([new Date(), user, act]);
    if (n > 1500) sh.deleteRows(1, 500);
  } catch (e) { }
}

/* ============================== BẢO TRÌ (khóa nhập lệnh toàn hệ thống) ============================== */
function getMaint_() { var s = PropertiesService.getScriptProperties().getProperty('maint'); return s ? JSON.parse(s) : null; }
function liveMaint_(m) { return m && m.on && (Date.now() - m.beat) < CONFIG.MAINT_STALE_MS ? m : null; }
function maint_(s, p) {
  if (!s.admin) fail_('Chỉ admin được bật bảo trì', 'PERM');
  var props = PropertiesService.getScriptProperties(), cur = liveMaint_(getMaint_());
  if (p.on) {
    if (cur && cur.by !== s.user) fail_('Đang có bảo trì khác (' + cur.by + ': ' + cur.op + ')', 'MAINT');
    var m = { on: true, op: p.op || 'Bảo trì', by: s.user, sid: String(p.sid || ''), at: Date.now(), beat: Date.now() };
    props.setProperty('maint', JSON.stringify(m)); return { ok: true, maint: m };
  }
  if (!p.on && ((cur && cur.by === s.user) || (p.force && s.admin) || (!cur && getMaint_()))) props.deleteProperty('maint');
  return { ok: true };
}

/* ============================== TÀI KHOẢN ============================== */
function hash_(pass, salt) {
  var h = salt + '|' + pass;
  for (var i = 0; i < PBKDF_ROUNDS; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt));
  return h;
}
function readAccounts_() {
  var sh = ssOf_('B1').getSheetByName(ACCT_TAB);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues().filter(function (r) { return r[1]; }).map(function (r) {
    return { id: String(r[0]), user: String(r[1]), role: String(r[2]), salt: String(r[3]), hash: String(r[4]), perm: String(r[5] || '{}'), updated: r[6] };
  });
}
function writeAccounts_(rows) {
  var sh = sheet_(ssOf_('B1'), ACCT_TAB);
  sh.clearContents();
  ensure_(sh, rows.length + 1, 7);
  sh.getRange(1, 1, 1, 7).setValues([['id', 'user', 'role', 'salt', 'hash', 'perm', 'updated']]);
  if (rows.length) sh.getRange(2, 1, rows.length, 7).setNumberFormat('@').setValues(rows.map(function (r) { return [r.id, r.user, r.role, r.salt, r.hash, r.perm, String(r.updated || Date.now())]; }));
  CacheService.getScriptCache().remove('acct');
}
function safeJson_(s, d) { try { return JSON.parse(s); } catch (e) { return d; } }
function accounts_() {
  var c = CacheService.getScriptCache(), s = c.get('acct');
  if (s) return JSON.parse(s);
  var r = readAccounts_(); c.put('acct', JSON.stringify(r), 120); return r;
}
function saveAdmin_(v, who) {
  var rows = readAccounts_(), ad = rows.filter(function (r) { return r.role === 'admin'; })[0];
  var u = String(v && v.user || '').trim(), pw = String(v && v.pass || '');
  if (!u) fail_('Thiếu tên đăng nhập admin');
  if (rows.some(function (r) { return r.role !== 'admin' && r.user.toLowerCase() === u.toLowerCase(); })) fail_('Trùng tên đăng nhập người dùng khác');
  if (!ad) { ad = { id: 'admin', role: 'admin', perm: '{}' }; rows.push(ad); }
  if (pw) { if (pw.length < 6) fail_('Mật khẩu cần có ít nhất 6 ký tự'); ad.salt = Utilities.getUuid().replace(/-/g, ''); ad.hash = hash_(pw, ad.salt); }
  var renamed = ad.user !== u; ad.user = u; ad.updated = Date.now();
  writeAccounts_(rows);
  return renamed ? { token: mkToken_(u) } : null;
}
function saveUsers_(list) {
  var rows = readAccounts_(), admin = rows.filter(function (r) { return r.role === 'admin'; }), old = rows.filter(function (r) { return r.role !== 'admin'; }), out = [];
  (list || []).forEach(function (u) {
    var nm = String(u.user || '').trim(); if (!nm) return;
    if (admin.some(function (a) { return a.user.toLowerCase() === nm.toLowerCase(); })) fail_('Tên "' + nm + '" trùng với admin');
    var ex = old.filter(function (o) { return o.id === String(u.id) || o.user === nm; })[0];
    var rec = { id: String(u.id || Utilities.getUuid()), user: nm, role: 'user', perm: JSON.stringify(u.perm || {}), updated: Date.now() };
    if (u.pass) { if (String(u.pass).length < 6) fail_('Mật khẩu của "' + nm + '" cần từ 6 ký tự'); rec.salt = Utilities.getUuid().replace(/-/g, ''); rec.hash = hash_(String(u.pass), rec.salt); }
    else if (ex) { rec.salt = ex.salt; rec.hash = ex.hash; }
    else fail_('Tài khoản mới "' + nm + '" cần mật khẩu');
    out.push(rec);
  });
  writeAccounts_(admin.concat(out));
}
function secret_() { var s = PropertiesService.getScriptProperties().getProperty('secret'); if (!s) fail_('Chưa chạy setup()'); return s; }
function mkToken_(user) {
  var pl = Utilities.base64EncodeWebSafe(JSON.stringify({ u: user, e: Date.now() + CONFIG.SESSION_HOURS * 3600000 }));
  var sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(pl, secret_()));
  return pl + '.' + sig;
}
function auth_(tok) {
  if (!tok || String(tok).indexOf('.') < 0) fail_('Chưa đăng nhập', 'AUTH');
  var parts = String(tok).split('.'), pl = parts[0];
  var sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(pl, secret_()));
  if (sig !== parts[1]) fail_('Phiên đăng nhập không hợp lệ', 'AUTH');
  var d; try { d = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(pl)).getDataAsString()); } catch (e) { fail_('Phiên đăng nhập không hợp lệ', 'AUTH'); }
  if (!d.e || d.e < Date.now()) fail_('Phiên đăng nhập đã hết hạn', 'AUTH');
  var a = accounts_().filter(function (r) { return r.user === d.u; })[0];
  if (!a) fail_('Tài khoản không còn tồn tại', 'AUTH');
  return { user: a.user, admin: a.role === 'admin', perm: safeJson_(a.perm, {}) };
}
function failKey_(u) { return 'fail:' + Utilities.base64EncodeWebSafe(String(u).toLowerCase()).slice(0, 40); }
function login_(p) {
  var u = String(p.user || '').trim(), pw = String(p.pass || '');
  if (!u || !pw) fail_('Nhập tên đăng nhập và mật khẩu');
  var cache = CacheService.getScriptCache(), fk = failKey_(u), n = +(cache.get(fk) || 0);
  if (n >= CONFIG.MAX_FAIL) fail_('Sai quá nhiều lần — thử lại sau 10 phút', 'LOCK');
  var a = readAccounts_().filter(function (r) { return r.user === u; })[0];
  if (!a || hash_(pw, a.salt) !== a.hash) { cache.put(fk, String(n + 1), 600); fail_('Tên đăng nhập hoặc mật khẩu không đúng', 'BAD'); }
  cache.remove(fk);
  log_(u, 'đăng nhập');
  return { ok: true, token: mkToken_(a.user), user: a.user, admin: a.role === 'admin', perm: safeJson_(a.perm, {}), vers: versions_(), maint: liveMaint_(getMaint_()) };
}
/* QUÊN MẬT KHẨU: chỉ cần đúng tên đăng nhập + nhập mật khẩu mới (client bắt nhập 2 lần). Có thể tắt ở CONFIG. */
function resetPw_(p) {
  if (!CONFIG.ALLOW_SELF_RESET) fail_('Chức năng quên mật khẩu đang tắt — liên hệ admin');
  var u = String(p.user || '').trim(), pw = String(p.pass || '');
  if (!u) fail_('Nhập tên đăng nhập');
  if (pw.length < 6) fail_('Mật khẩu cần có ít nhất 6 ký tự');
  var cache = CacheService.getScriptCache(), rk = 'rst:' + failKey_(u), n = +(cache.get(rk) || 0);
  if (n >= 5) fail_('Đặt lại quá nhiều lần — thử lại sau 1 giờ', 'LOCK');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var rows = readAccounts_(), a = rows.filter(function (r) { return r.user === u; })[0];
    cache.put(rk, String(n + 1), 3600);
    if (!a) fail_('Tên đăng nhập không tồn tại');
    if (a.role === 'admin' && !CONFIG.ALLOW_ADMIN_SELF_RESET) fail_('Tài khoản admin không đặt lại bằng cách này — liên hệ người quản trị hệ thống');
    a.salt = Utilities.getUuid().replace(/-/g, ''); a.hash = hash_(pw, a.salt); a.updated = Date.now();
    writeAccounts_(rows); log_(u, 'đặt lại mật khẩu (quên mật khẩu)');
  } finally { lock.releaseLock(); }
  CacheService.getScriptCache().remove(failKey_(u));
  return { ok: true };
}

/* ============================== LƯU TRỮ (dữ liệu nhập xuất cũ đã tách) ============================== */
function archPut_(s, p) {
  if (!s.admin) fail_('Chỉ admin', 'PERM');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = archSs_(), id = String(p.id).replace(/[^A-Za-z0-9_]/g, '');
    writeValue_(ss, 'LT_' + id, p.payload);
    var idx = readValue_(ss, ARCH_INDEX) || [], meta = p.meta || {}; meta.id = id;
    idx = idx.filter(function (x) { return x.id !== id; }); idx.push(meta);
    writeValue_(ss, ARCH_INDEX, idx);
    log_(s.user, 'lưu trữ ' + id);
    return { ok: true };
  } finally { lock.releaseLock(); }
}
function archList_(s) { return { ok: true, list: readValue_(archSs_(), ARCH_INDEX) || [] }; }
function archGet_(s, p) {
  var id = String(p.id).replace(/[^A-Za-z0-9_]/g, '');
  var v = readValue_(archSs_(), 'LT_' + id); if (v === undefined) fail_('Không thấy bản lưu trữ ' + id);
  return { ok: true, payload: v };
}
function archDel_(s, p) {
  if (!s.admin) fail_('Chỉ admin', 'PERM');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = archSs_(), id = String(p.id).replace(/[^A-Za-z0-9_]/g, ''), sh = ss.getSheetByName('LT_' + id);
    if (sh) ss.deleteSheet(sh);
    var idx = (readValue_(ss, ARCH_INDEX) || []).filter(function (x) { return x.id !== id; });
    writeValue_(ss, ARCH_INDEX, idx); log_(s.user, 'xóa lưu trữ ' + id);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ============================== DRIVE: LỆNH · PHIẾU · XNT · BILLING ============================== */
function top_(kind) {
  var names = { LENH: 'Lệnh', PHIEU: 'Phiếu', XNT: 'XNT', BILLING: 'Billing', BACKUP: 'Sao lưu' };
  var id = CONFIG.FOLDER_IDS[kind];
  if (id) return DriveApp.getFolderById(id);
  if (!CONFIG.ROOT_FOLDER_ID) fail_('Chưa điền CONFIG.ROOT_FOLDER_ID');
  return child_(DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID), names[kind]);
}
function child_(parent, name) {
  name = cleanName_(name);
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function folderPath_(parent, parts) { var f = parent; parts.forEach(function (n) { f = child_(f, n); }); return f; }
function cleanName_(s) { return String(s || 'khac').replace(/[\\\/:*?"<>|\r\n\t]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 100) || 'khac'; }
/* kind: LENH | PHIEU_NHAP | PHIEU_XUAT | XNT | BILLING */
function folderFor_(kind, cust, period) {
  switch (kind) {
    case 'LENH': return top_('LENH');
    case 'BACKUP': return top_('BACKUP');
    case 'PHIEU_NHAP': return folderPath_(top_('PHIEU'), ['Phiếu nhập', cust || 'khac']);
    case 'PHIEU_XUAT': return folderPath_(top_('PHIEU'), ['Phiếu xuất', cust || 'khac']);
    case 'XNT': return folderPath_(top_('XNT'), period ? [cust || 'khac', period] : [cust || 'khac']);
    case 'BILLING': return folderPath_(top_('BILLING'), period ? [cust || 'khac', period] : [cust || 'khac']);
    default: fail_('Loại thư mục không hợp lệ');
  }
}
function upload_(s, p) {
  if (p.kind === 'BACKUP' && !s.admin) fail_('Chỉ admin được lưu sao lưu', 'PERM');
  if (!p.b64 || String(p.b64).length > 45 * 1024 * 1024) fail_('File rỗng hoặc quá lớn (tối đa ~33 MB)');
  var folder = folderFor_(p.kind, p.cust, p.period), name = cleanName_(p.name);
  var blob = Utilities.newBlob(Utilities.base64Decode(p.b64), p.mime || 'application/octet-stream', name);
  var it = folder.getFilesByName(name); while (it.hasNext()) it.next().setTrashed(true);   // sửa / lưu lại = thay thế
  var f = folder.createFile(blob);
  return { ok: true, id: f.getId(), url: f.getUrl(), folderUrl: folder.getUrl() };
}
function folder_(s, p) { var f = folderFor_(p.kind, p.cust, p.period); return { ok: true, url: f.getUrl(), id: f.getId() }; }
/* chạy hằng ngày: xóa file trong thư mục Lệnh quá LENH_KEEP_DAYS ngày */
function cleanupLenh() {
  var lim = Date.now() - CONFIG.LENH_KEEP_DAYS * 86400000, it = top_('LENH').getFiles(), n = 0;
  while (it.hasNext()) { var f = it.next(); if (f.getDateCreated().getTime() < lim) { f.setTrashed(true); n++; } }
  Logger.log('Đã xóa ' + n + ' file lệnh cũ');
  try {   // giữ BACKUP_KEEP file sao lưu mới nhất
    var fs = [], bi = top_('BACKUP').getFiles();
    while (bi.hasNext()) fs.push(bi.next());
    fs.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
    fs.slice(CONFIG.BACKUP_KEEP).forEach(function (f) { f.setTrashed(true); });
  } catch (e) { }
}

/* ============================== TRẠNG THÁI · SAO LƯU · XUẤT BẢNG TỔNG ============================== */
function status_(s) {
  if (!s.admin) fail_('Chỉ admin', 'PERM');
  var drive = !!(CONFIG.ROOT_FOLDER_ID || CONFIG.FOLDER_IDS.PHIEU);
  return { ok: true, drive: drive, r2: false, files: { total: 0, noDrive: 0, noR2: 0 }, now: Date.now() };
}
/* sao lưu toàn bộ dữ liệu thành 1 file JSON trong thư mục Drive "Sao lưu" (+ tự dọn bản cũ ở cleanupLenh) */
function backupNow_(s) {
  if (!s.admin) fail_('Chỉ admin', 'PERM');
  var snap = { at: Date.now(), by: s.user, kv: {}, vers: versions_(), accounts: readAccounts_(), archives: readValue_(archSs_(), ARCH_INDEX) || [] };
  Object.keys(KEYMAP).forEach(function (k) { if (k === 'tva_acct' || k === 'tva_users') return; var v = readKey_(k); if (v !== undefined) snap.kv[k] = v; });
  var txt = JSON.stringify(snap), d = new Date(Date.now() + 7 * 3600000), stamp = d.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  var name = 'tva-sao-luu-' + stamp + '.json', out = { ok: true, name: name, size: txt.length, r2: false, drive: false };
  try {
    var f = top_('BACKUP').createFile(Utilities.newBlob(txt, 'application/json', name));
    out.drive = true; out.url = f.getUrl();
  } catch (e) { out.driveErr = String(e.message || e); }
  if (!out.drive) fail_('Sao lưu thất bại — Drive: ' + (out.driveErr || 'chưa cấu hình ROOT_FOLDER_ID'));
  log_(s.user, 'sao lưu dữ liệu ' + name);
  return out;
}

/* ---- làm phẳng lệnh nhập/xuất/giao dịch thành các dòng bảng (cùng logic bảng records trước đây) ---- */
var FLAT_HEAD = ['Nguồn', 'Ngày', 'Số lệnh', 'Trạng thái', 'Tồn đầu', 'Mã hàng', 'Tên hàng', 'ĐVT', 'Serial', 'Batch', 'HSD', 'Vị trí', 'Mã pallet', 'Số lượng', 'KL (kg)', 'CBM', 'Pallet', 'Ghi chú', 'Tài xế', 'Biển số', 'Người nhận', 'Loại GD', 'Đến vị trí', 'Loại cont/xe', 'Số cont', 'CBM cả cont', 'Tiền bậc giá'];
function num_(t) { if (t === null || t === undefined || t === '') return null; if (typeof t === 'number') return isFinite(t) ? t : null; return /^\s*-?[0-9]+([.][0-9]+)?\s*$/.test(String(t)) ? parseFloat(t) : null; }
function isoDate_(t) { var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(t || '').trim()); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : ''; }
function tierAmt_(tot, tier) {
  if (!tier || typeof tier !== 'object') return null;
  var rem = Math.max(tot || 0, 0), amt = 0;
  (tier.steps || []).forEach(function (st) { var q = num_(st.q), p = num_(st.p) || 0; if (q === null || q <= 0 || rem <= 0) return; var take = Math.min(rem, q); amt += take * p; rem -= take; });
  if (rem > 0) amt += rem * (num_(tier.rest) || 0);
  return amt;
}
function nz_(x) { return x === null || x === undefined ? '' : x; }
/* trả về [{cust, kind:'nhap'|'xuat'|'tx', row:[27 cột]}] */
function flatten_(data, tx, ncc, srcLabel) {
  var out = [], codeOf = {};
  (ncc || []).forEach(function (c) { if (c && c.name && !codeOf[c.name]) codeOf[c.name] = c.code; });
  ['nhap', 'xuat'].forEach(function (kind) {
    var D = (data && data[kind]) || {}, orders = D.orders || [], lines = D.lines || [], byO = {};
    lines.forEach(function (l) { (byO[l.oid] = byO[l.oid] || []).push(l); });
    orders.forEach(function (o) {
      var g = o.group || o.customer || '', cust = codeOf[g] || g || 'KHAC', ls = byO[o.id] || [null], ton = 0;
      if (kind === 'nhap') ls.forEach(function (l) { ton += (l && num_(l.weight)) || 0; });
      ton = ton / 1000;
      ls.forEach(function (l, i) {
        l = l || {}; var first = i === 0 && kind === 'nhap';
        out.push({ cust: cust, kind: kind, row: [srcLabel, isoDate_(o.date), o.orderNo || '', o.status || '', o.opening ? 'tồn đầu' : '', l.code || '', l.name || '', l.unit || '', l.serial || '', l.batch || '', l.exp || '', l.loc || '', l.plid || '',
          nz_(num_(l.qty)), nz_(num_(l.weight)), nz_(num_(l.cbm)), nz_(num_(l.pallet)), l.note || '', o.driver || '', o.plate || '', o.receiver || '', '', '',
          o.contType || '', nz_(num_(o.contNo)), first ? nz_(num_(o.contCbm)) : '', first && o.tier ? nz_(tierAmt_(ton, o.tier)) : '']});
      });
    });
  });
  (tx || []).forEach(function (t) {
    var g = t.grp || '', cust = codeOf[g] || g || 'KHAC';
    out.push({ cust: cust, kind: 'tx', row: [srcLabel, isoDate_(t.date), '', '', '', t.code || '', t.name || '', t.unit || '', t.serial || '', t.batch || '', t.exp || '', t.from || '', t.plid || '', nz_(num_(t.qty)), '', '', '', t.note || '', '', '', '', t.type || '', t.to || '', '', '', '', '']});
  });
  return out;
}
function writeTable_(ss, name, head, rows) {
  var sh = sheet_(ss, name); sh.clearContents();
  ensure_(sh, rows.length + 2, head.length);
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1);
  for (var i = 0; i < rows.length; i += 4000) { var part = rows.slice(i, i + 4000); sh.getRange(2 + i, 1, part.length, head.length).setNumberFormat('@').setValues(part); }
}
/* Ghi ra Google Sheet: (1) GiaoDich_TatCa = TẤT CẢ lệnh của mọi khách trong 1 bảng để tra cứu;
   (2) mỗi khách 3 tab <MÃ>_NHAP / <MÃ>_XUAT / <MÃ>_TON (giao dịch tồn);  (3) danh sách tài khoản (không kèm mật khẩu) */
function exportSheet_(s) {
  if (!s.admin) fail_('Chỉ admin', 'PERM');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = ssOf_('B4'), ncc = readKey_('tva_ncc') || [], data = readKey_('tva_data'), tx = readKey_('tva_tx') || [];
    var all = flatten_(data, tx, ncc, '');
    var idx = readValue_(archSs_(), ARCH_INDEX) || [];
    idx.forEach(function (m) {
      var pl = readValue_(archSs_(), 'LT_' + m.id); if (!pl) return;
      all = all.concat(flatten_({ nhap: pl.orders && pl.orders.nhap, xuat: pl.orders && pl.orders.xuat }, pl.tx, ncc, 'lưu trữ'));
    });
    var KN = { nhap: 'Nhập', xuat: 'Xuất', tx: 'Giao dịch khác' }, flat = all.map(function (r) { return [r.cust, KN[r.kind]].concat(r.row); });
    writeTable_(ss, 'GiaoDich_TatCa', ['Mã KH', 'Loại'].concat(FLAT_HEAD), flat);
    var by = {}, n = 1;
    all.forEach(function (r) { (by[r.cust] = by[r.cust] || { nhap: [], xuat: [], tx: [] })[r.kind].push(r.row); });
    Object.keys(by).forEach(function (c) {
      [['nhap', 'NHAP'], ['xuat', 'XUAT'], ['tx', 'TON']].forEach(function (kk) {
        writeTable_(ss, String(c).replace(/[\[\]\*\?\/\\:]/g, '_').slice(0, 20) + '_' + kk[1], FLAT_HEAD, by[c][kk[0]]); n++;
      });
    });
    var acc = readAccounts_(), sh = sheet_(ss, 'SaoLuu_TaiKhoan'); sh.clearContents(); ensure_(sh, acc.length + 2, 5);
    sh.getRange(1, 1, 1, 5).setValues([['id', 'user', 'role', 'perm', 'updated']]);
    if (acc.length) sh.getRange(2, 1, acc.length, 5).setNumberFormat('@').setValues(acc.map(function (a) { return [a.id, a.user, a.role, a.perm, String(a.updated || '')]; }));
    log_(s.user, 'xuất bảng tổng ' + flat.length + ' dòng');
    return { ok: true, tabs: n + 1, records: flat.length, url: ss.getUrl(), at: Date.now() };
  } finally { lock.releaseLock(); }
}

/* ============================== XÓA SẠCH DỮ LIỆU ĐỂ LÀM LẠI TỪ ĐẦU ==============================
   Xóa toàn bộ dữ liệu nghiệp vụ (khách, mã hàng, vị trí, lệnh nhập/xuất, tồn, kho lưu trữ, chấm công, billing…).
   GIỮ NGUYÊN: tài khoản đăng nhập, nhật ký, các tab sao lưu <MÃ>_NHAP…, file trên Drive.
   An toàn: phải đặt Script Property  ALLOW_RESET = YES  (Cài đặt dự án → Thuộc tính tập lệnh) rồi mới chạy được; chạy xong tự xóa cờ. */
function resetAllData() {
  var sp = PropertiesService.getScriptProperties();
  if (sp.getProperty('ALLOW_RESET') !== 'YES') fail_('Chưa bật cờ: thêm Script Property ALLOW_RESET = YES rồi chạy lại. (Hành động này xóa toàn bộ dữ liệu nghiệp vụ!)');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var done = [];
    Object.keys(KEYMAP).forEach(function (k) {
      if (k === 'tva_acct' || k === 'tva_users') return;
      var ss = ssOf_(KEYMAP[k]), tabs = k === 'tva_data' ? [].concat(DATA_TABS.nhap, DATA_TABS.xuat) : [TABNAME[k]];
      tabs.forEach(function (t) { var sh = ss.getSheetByName(t); if (sh) { sh.clearContents(); done.push(t); } });
      sp.deleteProperty('m:' + k);
    });
    var as = archSs_();
    as.getSheets().forEach(function (sh) {
      var n = sh.getName();
      if (n === ARCH_INDEX || n.indexOf('LT_') === 0) { sh.clearContents(); try { as.deleteSheet(sh); } catch (e) { } done.push(n); }
    });
    sp.deleteProperty('ALLOW_RESET');
    Logger.log('Đã xóa ' + done.length + ' bảng dữ liệu. Mở hệ thống, đăng nhập → hệ thống sẽ nạp lại dữ liệu đầu (SKX + CitiPower) hoặc bạn nhập gói dữ liệu mới.');
  } finally { lock.releaseLock(); }
}

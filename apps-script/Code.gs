/**
 * Hay Day Shop — Apps Script trừ kho khi đã giao hàng.
 *
 * HƯỚNG DẪN TRIỂN KHAI (làm một lần, trong tài khoản Google của chủ shop):
 * 1. Mở Google Sheet "Kho hàng Hay Day Shop" > menu Tiện ích mở rộng (Extensions)
 *    > Apps Script. Xóa code mẫu, dán toàn bộ file này vào, bấm Lưu.
 * 2. Đặt mật khẩu quản trị: biểu tượng bánh răng Cài đặt dự án (Project Settings)
 *    > mục Thuộc tính tập lệnh (Script Properties) > Thêm thuộc tính:
 *    tên ADMIN_PASSWORD, giá trị là mật khẩu tự chọn. KHÔNG ghi mật khẩu vào
 *    code này, không gửi mật khẩu vào chat.
 *    (Cách khác: sửa mật khẩu trong hàm datMatKhauQuanTri() ở cuối file rồi
 *    chạy hàm đó một lần, sau đó xóa mật khẩu khỏi code và lưu lại.)
 * 3. Bấm Deploy > New deployment > chọn loại Web app:
 *    - Execute as: Me (chính chủ shop)
 *    - Who has access: Anyone
 *    Bấm Deploy, cấp quyền khi Google hỏi, rồi copy URL dạng
 *    https://script.google.com/macros/s/.../exec
 * 4. Mở trang tool.html của shop > Cài đặt kết nối trừ kho > dán URL,
 *    nhập mật khẩu > bấm "Kiểm tra kết nối".
 *
 * CÁCH HOẠT ĐỘNG:
 * - Nhận POST JSON {action:'ping'|'deliver', password, orderId, lines:[{id,sets}]}.
 * - 'updateItem': chủ shop sửa trực tiếp giá (cột E), gói (cột D) và
 *   số món lẻ (cột G) của một món từ trang tool.html; giá/qty để null
 *   là xóa ô đó, không gửi trường nào thì giữ nguyên trường đó.
 * - 'deliver': khóa toàn bộ thao tác bằng LockService, kiểm tra TẤT CẢ dòng
 *   trước (món tồn tại, cột G đã có số, đủ món lẻ) rồi mới trừ cột G cho
 *   tất cả. Có lỗi ở bất kỳ dòng nào thì không trừ món nào.
 * - Chống trừ trùng: mỗi phiếu có orderId riêng; lịch sử ghi ở tab
 *   "Lịch sử giao" (tự tạo nếu chưa có). orderId đã xử lý thì trả
 *   already_processed và không trừ lại.
 * - Sheet kho: tab "Kho", cột A mã món, C tên món, G số món lẻ trong game.
 *   Gói: Thẻ màu (m01) 1.000 món/set, Bó hoa kim cương (p26) 50 món/set,
 *   dịch vụ farm (s01-s08: Nâng Barn/Silo, Mở đất, Khai thác) 1 đơn vị/set,
 *   còn lại 100 món/set.
 */

var SHEET_KHO = 'Kho';
var SHEET_LICH_SU = 'Lịch sử giao';
var COT_MA = 1;    // A
var COT_TEN = 3;   // C
var COT_LE = 7;    // G — số món lẻ trong game

function doGet() {
  return ContentService.createTextOutput('Hay Day Shop Apps Script dang hoat dong.');
}

function doPost(e) {
  try {
    var body = {};
    try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
    catch (err) { return json_({ ok: false, error: 'invalid', message: 'Dữ liệu gửi lên không phải JSON hợp lệ.' }); }

    if (body.action === 'createOrder') return createOrder_(body);
    if (body.action === 'searchRentalPublic') return searchRentalPublic_(body);
    var expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
    if (!expected) {
      return json_({ ok: false, error: 'server_not_configured',
        message: 'Apps Script chưa đặt mật khẩu ADMIN_PASSWORD trong Script Properties.' });
    }
    if (!body.password || String(body.password) !== String(expected)) {
      return json_({ ok: false, error: 'unauthorized', message: 'Sai mật khẩu quản trị.' });
    }
    if (body.action === 'ping') return json_({ ok: true, status: 'pong' });
    if (body.action === 'deliver') return deliver_(body);
    if (body.action === 'updateItem') return updateItem_(body);
    if (body.action === 'setStatus') return setStatus_(body);
    if (body.action === 'setNotice') return setNotice_(body);
    if (body.action === 'listOrders') return listOrders_(body);
    if (body.action === 'completeOrder') return completeOrder_(body);
    if (body.action === 'cancelOrder') return cancelOrder_(body);
    if (body.action === 'listRentals') return listRentals_(body);
    if (body.action === 'addRental') return addRental_(body);
    if (body.action === 'extendRental') return extendRental_(body);
    if (body.action === 'deleteRental') return deleteRental_(body);
    return json_({ ok: false, error: 'invalid', message: 'action không hợp lệ.' });
  } catch (err) {
    return json_({ ok: false, error: 'server_error', message: 'Lỗi máy chủ: ' + err.message });
  }
}

function packOf_(id, detail) {
  if (id.charAt(0) === 's') return 1;
  var m = String(detail || '').trim().match(/^([0-9][0-9.]*)/);
  if (m) {
    var n = parseInt(m[1].replace(/\./g, ''), 10);
    if (n > 0) return n;
  }
  if (id === 'm01') return 1000;
  if (id === 'p26') return 50;
  if (['p55','p56','p57','p58','p59','p60','p61','p62'].indexOf(id) >= 0) return 50;
  return 100;
}

function deliver_(body) {
  var orderId = String(body.orderId || '').trim();
  if (orderId.length < 8 || orderId.length > 100) {
    return json_({ ok: false, error: 'invalid', message: 'Thiếu mã phiếu (orderId) hợp lệ.' });
  }
  if (!Array.isArray(body.lines) || !body.lines.length) {
    return json_({ ok: false, error: 'invalid', message: 'Phiếu không có món nào.' });
  }
  // Gộp các dòng trùng mã món, kiểm tra số set là số nguyên dương.
  var wanted = {}, order = [];
  for (var i = 0; i < body.lines.length; i++) {
    var line = body.lines[i] || {};
    var id = String(line.id || '').trim();
    var sets = Number(line.sets);
    if (!id || !isFinite(sets) || Math.floor(sets) !== sets || sets <= 0) {
      return json_({ ok: false, error: 'invalid',
        message: 'Dòng không hợp lệ: mã "' + id + '", số set "' + line.sets + '".' });
    }
    if (!wanted[id]) { wanted[id] = 0; order.push(id); }
    wanted[id] += sets;
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var kho = ss.getSheetByName(SHEET_KHO);
    if (!kho) return json_({ ok: false, error: 'server_error', message: 'Không thấy tab "' + SHEET_KHO + '" trong Sheet.' });
    var history = getHistorySheet_(ss);

    // Chống trừ trùng: orderId đã có trong lịch sử thì không trừ lại.
    if (orderProcessed_(history, orderId)) {
      return json_({ ok: true, status: 'already_processed',
        message: 'Phiếu này đã được trừ kho trước đó, không trừ lại.', details: [] });
    }

    // Đọc toàn bộ kho: mã món -> {row, name, qty}
    var values = kho.getDataRange().getValues();
    var stock = {};
    for (var r = 1; r < values.length; r++) {
      var code = String(values[r][COT_MA - 1] || '').trim();
      if (!code) continue;
      stock[code] = {
        row: r + 1,
        name: String(values[r][COT_TEN - 1] || code),
        qty: values[r][COT_LE - 1],
        detail: values[r][3]
      };
    }

    // Kiểm tra TẤT CẢ dòng trước khi trừ bất kỳ món nào.
    var problems = [], plan = [];
    order.forEach(function (id) {
      var sets = wanted[id], pack = packOf_(id, stock[id] ? stock[id].detail : ''), need = sets * pack;
      var item = stock[id];
      if (!item) {
        problems.push({ id: id, name: id, reason: 'mã món không có trong Sheet', kind: 'unknown_item' });
        return;
      }
      var qty = (item.qty === '' || item.qty === null || item.qty === undefined) ? null : Number(item.qty);
      if (qty === null || !isFinite(qty)) {
        problems.push({ id: id, name: item.name, reason: 'chưa nhập số món lẻ ở cột G', kind: 'missing_stock' });
        return;
      }
      if (qty < need) {
        problems.push({ id: id, name: item.name, kind: 'insufficient',
          reason: 'kho còn ' + qty + ' món lẻ (' + Math.floor(qty / pack) + ' set), phiếu cần ' + need + ' món (' + sets + ' set)' });
        return;
      }
      plan.push({ id: id, name: item.name, row: item.row, sets: sets, pack: pack, need: need, before: qty, after: qty - need });
    });
    if (problems.length) {
      var kind = problems[0].kind;
      return json_({ ok: false, error: kind,
        message: 'Chưa trừ món nào vì phiếu có vấn đề:', details: problems });
    }

    // Mọi dòng đều đủ hàng: trừ cột G cho tất cả, ghi lịch sử.
    var now = new Date();
    var details = plan.map(function (p) {
      kho.getRange(p.row, COT_LE).setValue(p.after);
      history.appendRow([now, orderId, p.id, p.name, p.sets, p.need, p.before, p.after]);
      return { id: p.id, name: p.name, sets: p.sets, deducted: p.need,
        before: p.before, after: p.after, remainingSets: Math.floor(p.after / p.pack) };
    });
    SpreadsheetApp.flush();
    return json_({ ok: true, status: 'delivered', message: 'Đã trừ kho xong.', details: details });
  } finally {
    lock.releaseLock();
  }
}


/* ===== Chủ shop cập nhật kho trực tiếp từ tool.html =====
 * body: {action:'updateItem', password, id, price?, qty?, detail?}
 * price = giá 1 set (cột E), qty = số món lẻ (cột G), detail = gói (cột D,
 * ví dụ "100 cái"). Trường nào không gửi thì giữ nguyên; gửi null là xóa ô. */
function updateItem_(body) {
  var id = String(body.id || '').trim();
  if (!/^[a-z][0-9]{2,3}$/.test(id)) {
    return json_({ ok: false, error: 'invalid', message: 'Mã món không hợp lệ: "' + id + '".' });
  }
  var hasPrice = Object.prototype.hasOwnProperty.call(body, 'price');
  var hasQty = Object.prototype.hasOwnProperty.call(body, 'qty');
  var hasDetail = Object.prototype.hasOwnProperty.call(body, 'detail');
  if (!hasPrice && !hasQty && !hasDetail) {
    return json_({ ok: false, error: 'invalid', message: 'Không có gì để cập nhật.' });
  }
  var price = null, qty = null, detail = '';
  if (hasPrice && body.price !== null) {
    price = Number(body.price);
    if (!isFinite(price) || Math.floor(price) !== price || price < 0 || price > 100000000) {
      return json_({ ok: false, error: 'invalid', message: 'Giá phải là số nguyên từ 0 đến 100.000.000.' });
    }
  }
  if (hasQty && body.qty !== null) {
    qty = Number(body.qty);
    if (!isFinite(qty) || Math.floor(qty) !== qty || qty < 0 || qty > 10000000) {
      return json_({ ok: false, error: 'invalid', message: 'Số món lẻ phải là số nguyên từ 0 đến 10.000.000.' });
    }
  }
  if (hasDetail) {
    detail = String(body.detail || '').trim().slice(0, 80);
    if (!/^[0-9]/.test(detail)) {
      return json_({ ok: false, error: 'invalid', message: 'Gói phải bắt đầu bằng số món mỗi set, ví dụ "100 cái".' });
    }
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var kho = ss.getSheetByName(SHEET_KHO);
    if (!kho) return json_({ ok: false, error: 'server_error', message: 'Không thấy tab "' + SHEET_KHO + '" trong Sheet.' });
    var values = kho.getDataRange().getValues();
    for (var r = 1; r < values.length; r++) {
      if (String(values[r][COT_MA - 1] || '').trim() !== id) continue;
      var row = r + 1;
      if (hasDetail) kho.getRange(row, 4).setValue(detail);
      if (hasPrice) kho.getRange(row, 5).setValue(price === null ? '' : price);
      if (hasQty) kho.getRange(row, COT_LE).setValue(qty === null ? '' : qty);
      SpreadsheetApp.flush();
      var pack = packOf_(id, hasDetail ? detail : values[r][3]);
      return json_({ ok: true, status: 'updated', item: {
        id: id, name: String(values[r][COT_TEN - 1] || id),
        detail: hasDetail ? detail : String(values[r][3] || ''),
        price: hasPrice ? price : (values[r][4] === '' ? null : Number(values[r][4])),
        qty: hasQty ? qty : (values[r][COT_LE - 1] === '' ? null : Number(values[r][COT_LE - 1])),
        pack: pack
      }});
    }
    return json_({ ok: false, error: 'unknown_item', message: 'Mã món ' + id + ' không có trong Sheet.' });
  } finally {
    lock.releaseLock();
  }
}

function getHistorySheet_(ss) {
  var sheet = ss.getSheetByName(SHEET_LICH_SU);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_LICH_SU);
    sheet.appendRow(['Thời gian', 'Mã phiếu (orderId)', 'Mã món', 'Tên món',
      'Số set đã giao', 'Món lẻ đã trừ', 'Tồn trước (món lẻ)', 'Tồn sau (món lẻ)']);
  }
  return sheet;
}

function orderProcessed_(history, orderId) {
  var last = history.getLastRow();
  if (last < 2) return false;
  var ids = history.getRange(2, 2, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === orderId) return true;
  }
  return false;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Cách đặt mật khẩu thay cho Script Properties:
 * sửa 'DOI_MAT_KHAU_NAY' thành mật khẩu tự chọn, chạy hàm này một lần
 * (nút Run trong Apps Script), rồi xóa mật khẩu khỏi code và lưu lại.
 */
function datMatKhauQuanTri() {
  var matKhau = 'DOI_MAT_KHAU_NAY';
  if (matKhau === 'DOI_MAT_KHAU_NAY') {
    throw new Error('Hãy sửa DOI_MAT_KHAU_NAY thành mật khẩu của bạn trước khi chạy.');
  }
  PropertiesService.getScriptProperties().setProperty('ADMIN_PASSWORD', matKhau);
}

function setStatus_(body) {
  var status = String(body.status || '').trim();
  if (status !== 'on' && status !== 'off') {
    return json_({ ok: false, error: 'invalid', message: 'Trạng thái phải là on hoặc off.' });
  }
  var reopenAt = String(body.reopenAt || '').trim();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('CauHinh');
  if (!sh) sh = ss.insertSheet('CauHinh');
  sh.getRange('A1:B2').setValues([
    ['trangThai', status],
    ['moLaiLuc', status === 'off' ? reopenAt : ''],
  ]);
  return json_({ ok: true, status: status, reopenAt: status === 'off' ? reopenAt : '' });
}

function setNotice_(body) {
  var message = String(body.message || '').slice(0, 2000);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('CauHinh');
  if (!sh) sh = ss.insertSheet('CauHinh');
  sh.getRange('A3:B3').setValues([['thongBao', message]]);
  return json_({ ok: true, message: message });
}

function getOrdersSheet_(ss) {
  var sh = ss.getSheetByName('DonHang');
  if (!sh) {
    sh = ss.insertSheet('DonHang');
    sh.getRange('A1:I1').setValues([['MaDon','ThoiGian','Khach','Farm','GhiChu','ChiTiet','TongTien','TrangThai','LinesJson']]);
  }
  return sh;
}
function createOrder_(body) {
  var code = String(body.code || '').trim().toUpperCase();
  if (!/^HDS[A-Z0-9]{6,30}$/.test(code)) return json_({ ok: false, error: 'invalid', message: 'Mã đơn không hợp lệ.' });
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 50) {
    return json_({ ok: false, error: 'invalid', message: 'Đơn không có món nào.' });
  }
  var lines = [], total = 0, detail = [];
  for (var i = 0; i < body.lines.length; i++) {
    var l = body.lines[i] || {};
    var id = String(l.id || '').trim(), sets = Number(l.sets), price = Number(l.price);
    if (!/^[a-z][0-9]{2,3}$/.test(id) || !isFinite(sets) || Math.floor(sets) !== sets || sets <= 0 || sets > 999 ||
        !isFinite(price) || price < 0 || price > 100000000) {
      return json_({ ok: false, error: 'invalid', message: 'Dòng đơn không hợp lệ.' });
    }
    var name = String(l.name || id).slice(0, 120);
    lines.push({ id: id, sets: sets });
    total += sets * price;
    detail.push(name + ' x' + sets);
  }
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = getOrdersSheet_(ss);
    var values = sh.getDataRange().getValues();
    for (var r = 1; r < values.length; r++) {
      if (String(values[r][0]) === code) {
        if (String(values[r][7]) === 'Chờ giao') {
          sh.getRange(r + 1, 1, 1, 9).setValues([[code, new Date(), String(body.customer || '').slice(0,100),
            String(body.farm || '').slice(0,160), String(body.note || '').slice(0,500),
            detail.join('; '), total, 'Chờ giao', JSON.stringify(lines)]]);
          return json_({ ok: true, status: 'updated', code: code, total: total });
        }
        return json_({ ok: true, status: 'exists', code: code });
      }
    }
    sh.appendRow([code, new Date(), String(body.customer || '').slice(0,100), String(body.farm || '').slice(0,160),
      String(body.note || '').slice(0,500), detail.join('; '), total, 'Chờ giao', JSON.stringify(lines)]);
    return json_({ ok: true, status: 'created', code: code, total: total });
  } finally { lock.releaseLock(); }
}
function listOrders_(body) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = getOrdersSheet_(ss);
  var values = sh.getDataRange().getValues();
  var out = [];
  for (var r = values.length - 1; r >= 1 && out.length < 50; r--) {
    if (String(values[r][7]) !== 'Chờ giao') continue;
    out.push({ code: String(values[r][0]), time: values[r][1] ? new Date(values[r][1]).toISOString() : '',
      customer: String(values[r][2] || ''), farm: String(values[r][3] || ''), note: String(values[r][4] || ''),
      detail: String(values[r][5] || ''), total: Number(values[r][6] || 0),
      lines: JSON.parse(String(values[r][8] || '[]')) });
  }
  return json_({ ok: true, orders: out });
}
function setOrderStatus_(body, status) {
  var code = String(body.code || '').trim().toUpperCase();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = getOrdersSheet_(ss);
  var values = sh.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][0]) === code) {
      sh.getRange(r + 1, 8).setValue(status);
      if (body.method === 'friend' || body.method === 'follow') {
        var tag = body.method === 'friend' ? '[Kết bạn] ' : '[Theo dõi] ';
        var oldNote = String(values[r][4] || '').replace(/^\[(Kết bạn|Theo dõi)\]\s*/, '');
        sh.getRange(r + 1, 5).setValue(tag + oldNote);
      }
      return json_({ ok: true, code: code, status: status });
    }
  }
  return json_({ ok: false, error: 'not_found', message: 'Không thấy đơn ' + code });
}
function completeOrder_(body) { return setOrderStatus_(body, 'Đã giao'); }
function cancelOrder_(body) { return setOrderStatus_(body, 'Đã hủy'); }

/* ===== Khách mua Barn/Silo theo ngày (tab KhachBarnSilo) =====
 * Cột: Ma, Khach, Farm, Loai, Goi, NgayBatDau, SoNgay, NgayHetHan, GhiChu
 * NgayHetHan = NgayBatDau + SoNgay (ngày cuối còn dùng được là ngày trước đó,
 * tool tính số ngày còn lại theo ngày hết hạn này). */
function getRentalsSheet_(ss) {
  var sh = ss.getSheetByName('KhachBarnSilo');
  if (!sh) {
    sh = ss.insertSheet('KhachBarnSilo');
    sh.getRange('A1:J1').setValues([['Ma','Khach','Farm','Loai','Goi','NgayBatDau','SoNgay','NgayHetHan','GhiChu','MaFarm']]);
  }
  if (!sh.getRange('J1').getValue()) sh.getRange('J1').setValue('MaFarm');
  return sh;
}
function rentalRow_(v) {
  return { code: String(v[0] || ''), customer: String(v[1] || ''), farm: String(v[2] || ''),
    kind: String(v[3] || ''), plan: String(v[4] || ''),
    start: v[5] ? new Date(v[5]).toISOString() : '', days: Number(v[6] || 0),
    end: v[7] ? new Date(v[7]).toISOString() : '', note: String(v[8] || ''), farmCode: String(v[9] || '') };
}
function listRentals_(body) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = getRentalsSheet_(ss);
  var values = sh.getDataRange().getValues();
  var out = [];
  for (var r = 1; r < values.length; r++) {
    if (!String(values[r][0] || '').trim()) continue;
    out.push(rentalRow_(values[r]));
  }
  out.sort(function (a, b) { return String(a.end).localeCompare(String(b.end)); });
  return json_({ ok: true, rentals: out });
}
function addRental_(body) {
  var customer = String(body.customer || '').trim().slice(0, 100);
  var farm = String(body.farm || '').trim().slice(0, 160);
  var farmCode = String(body.farmCode || '').trim().toUpperCase().slice(0, 40);
  var kind = String(body.kind || '').trim();
  var plan = String(body.plan || '').trim().slice(0, 80);
  var days = Number(body.days);
  var start = body.start ? new Date(body.start) : new Date();
  if (!customer && !farm) return json_({ ok: false, error: 'invalid', message: 'Nhập tên khách hoặc tên farm.' });
  if (['Barn', 'Silo', 'Barn + Silo', 'Mở Đất', 'Barn + Silo + Mở Đất'].indexOf(kind) < 0) return json_({ ok: false, error: 'invalid', message: 'Loại phải là Barn, Silo, Barn + Silo, Mở Đất hoặc Barn + Silo + Mở Đất.' });
  if (!isFinite(days) || Math.floor(days) !== days || days <= 0 || days > 3650) return json_({ ok: false, error: 'invalid', message: 'Số ngày không hợp lệ.' });
  if (isNaN(start)) return json_({ ok: false, error: 'invalid', message: 'Ngày bắt đầu không hợp lệ.' });
  var end = new Date(start.getTime() + days * 86400000);
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = getRentalsSheet_(ss);
    var code = 'BS' + Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyMMddHHmmss') +
      Math.floor(Math.random() * 90 + 10);
    sh.appendRow([code, customer, farm, kind, plan, start, days, end, String(body.note || '').slice(0, 500), farmCode]);
    SpreadsheetApp.flush();
    return json_({ ok: true, rental: rentalRow_([code, customer, farm, kind, plan, start, days, end, String(body.note || ''), farmCode]) });
  } finally { lock.releaseLock(); }
}
function extendRental_(body) {
  var code = String(body.code || '').trim();
  var add = Number(body.days);
  if (!isFinite(add) || Math.floor(add) !== add || add === 0 || Math.abs(add) > 3650) {
    return json_({ ok: false, error: 'invalid', message: 'Số ngày gia hạn không hợp lệ.' });
  }
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = getRentalsSheet_(ss);
    var values = sh.getDataRange().getValues();
    for (var r = 1; r < values.length; r++) {
      if (String(values[r][0]) !== code) continue;
      var days = Number(values[r][6] || 0) + add;
      if (days <= 0) return json_({ ok: false, error: 'invalid', message: 'Tổng số ngày phải lớn hơn 0.' });
      var start = new Date(values[r][5]);
      var end = new Date(start.getTime() + days * 86400000);
      sh.getRange(r + 1, 7, 1, 2).setValues([[days, end]]);
      SpreadsheetApp.flush();
      values[r][6] = days; values[r][7] = end;
      return json_({ ok: true, rental: rentalRow_(values[r]) });
    }
    return json_({ ok: false, error: 'not_found', message: 'Không thấy khách ' + code });
  } finally { lock.releaseLock(); }
}
function deleteRental_(body) {
  var code = String(body.code || '').trim();
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = getRentalsSheet_(ss);
    var values = sh.getDataRange().getValues();
    for (var r = 1; r < values.length; r++) {
      if (String(values[r][0]) === code) {
        sh.deleteRow(r + 1);
        SpreadsheetApp.flush();
        return json_({ ok: true, code: code });
      }
    }
    return json_({ ok: false, error: 'not_found', message: 'Không thấy khách ' + code });
  } finally { lock.releaseLock(); }
}

/* ===== Khách chỉ xem số ngày còn lại (không cần mật khẩu, không sửa được) =====
 * Chỉ trả khách khớp mã BS... hoặc tên farm/tên khách gõ gần đúng,
 * không trả ghi chú nội bộ. */
function publicRental_(v) {
  var r = rentalRow_(v);
  return { customer: r.customer, farm: r.farm, farmCode: r.farmCode, kind: r.kind, plan: r.plan,
    start: r.start, days: r.days, end: r.end };
}
function normText_(s) {
  return String(s || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
}
function searchRentalPublic_(body) {
  var q = String(body.query || '').trim();
  if (q.length < 3) return json_({ ok: false, error: 'invalid', message: 'Nhập mã khách hoặc tên farm (ít nhất 3 ký tự).' });
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = getRentalsSheet_(ss);
  var values = sh.getDataRange().getValues();
  var nq = normText_(q), out = [];
  for (var r = 1; r < values.length && out.length < 20; r++) {
    var code = String(values[r][0] || '');
    if (!code) continue;
    if (code.toUpperCase() === q.toUpperCase() ||
        String(values[r][9] || '').toUpperCase() === q.toUpperCase() ||
        normText_(values[r][1]).indexOf(nq) >= 0 ||
        normText_(values[r][2]).indexOf(nq) >= 0) {
      out.push(publicRental_(values[r]));
    }
  }
  return json_({ ok: true, rentals: out });
}

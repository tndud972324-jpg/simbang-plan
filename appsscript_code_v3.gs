/* ============================================================
   심방명단 ↔ 웹앱 연동 다리 v3 (Google Apps Script)
   ------------------------------------------------------------
   보안: 허용 이메일만 + 로그 기록
   읽기: JSONP 지원 (?callback=... 있으면 JSONP로 응답)
   명단 탭 열: A=지역 B=이름 C=구분 D=1차심방 E=1차심방일 F=메모
   로그 탭 열: A=시각 B=이메일 C=동작 D=대상 E=상세
   ============================================================ */

const SHEET_NAME = '시트1';   // ⚠ 명단 탭 이름
const LOG_SHEET  = '로그';

// ⚠ 접근 허용 이메일 (소문자로)
const ALLOWED_EMAILS = [
  'sazatleader@gmail.com',   // 본인(서기)
  // '화정팀장@gmail.com',
  // ... 팀장님들 추가
];

function getSheet_() { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME); }
function currentEmail_() { return (Session.getActiveUser().getEmail() || '').toLowerCase(); }
function isAllowed_(email) { return ALLOWED_EMAILS.map(e=>e.toLowerCase()).indexOf(email) !== -1; }

function log_(email, action, target, detail) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let lg = ss.getSheetByName(LOG_SHEET);
    if (!lg) lg = ss.insertSheet(LOG_SHEET);
    if (lg.getLastRow() === 0) lg.appendRow(['시각','이메일','동작','대상','상세']);
    const ts = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
    lg.appendRow([ts, email||'(미상)', action, target||'', detail||'']);
  } catch (err) {}
}

/* ---------- 읽기 (JSONP 지원) ---------- */
function doGet(e) {
  const cb = e && e.parameter && e.parameter.callback;
  const email = currentEmail_();

  let payload;
  if (!email) {
    payload = { ok:false, error:'NO_LOGIN' };
  } else if (!isAllowed_(email)) {
    log_(email,'접근거부','doGet','');
    payload = { ok:false, error:'NOT_ALLOWED', email:email };
  } else {
    try {
      const sh = getSheet_();
      const values = sh.getDataRange().getValues();
      const rows = [];
      for (let i = 1; i < values.length; i++) {
        const r = values[i];
        if (!r[1]) continue;
        rows.push({
          row: i + 1,
          region: String(r[0]||''), name: String(r[1]||''), type: String(r[2]||''),
          done: r[3]===true || r[3]==='O' || r[3]==='o',
          date: r[4] ? formatMD_(r[4]) : '',
          dateISO: r[4] ? formatISO_(r[4]) : '',
          memo: String(r[5]||''),
        });
      }
      log_(email,'조회','doGet',rows.length+'명');
      payload = { ok:true, email:email, rows:rows };
    } catch (err) { payload = { ok:false, error:String(err) }; }
  }
  return reply_(payload, cb);
}

/* ---------- 쓰기 ---------- */
function doPost(e) {
  const email = currentEmail_();
  if (!email)             return reply_({ ok:false, error:'NO_LOGIN' });
  if (!isAllowed_(email)) { log_(email,'접근거부','doPost',''); return reply_({ ok:false, error:'NOT_ALLOWED', email:email }); }

  try {
    const body = JSON.parse(e.postData.contents);
    const sh = getSheet_();

    if (body.action === 'toggle') {
      const row = Number(body.row);
      const nm  = sh.getRange(row,2).getValue();
      const cur = sh.getRange(row,4).getValue();
      const isDone = (cur===true || cur==='O' || cur==='o');
      if (isDone) {
        sh.getRange(row,4).setValue(''); sh.getRange(row,5).setValue('');
        log_(email,'심방해제',nm,'');
      } else {
        sh.getRange(row,4).setValue('O');
        sh.getRange(row,5).setValue(body.date || todayKST_());
        log_(email,'심방완료',nm, body.date||todayKST_());
      }
      return reply_({ ok:true });
    }

    if (body.action === 'setdate') {
      const row = Number(body.row);
      sh.getRange(row,5).setValue(body.date||'');
      log_(email,'날짜수정',sh.getRange(row,2).getValue(),body.date||'');
      return reply_({ ok:true });
    }

    if (body.action === 'memo') {
      const row = Number(body.row);
      sh.getRange(row,6).setValue(body.memo||'');
      log_(email,'메모',sh.getRange(row,2).getValue(),(body.memo||'').slice(0,20));
      return reply_({ ok:true });
    }

    if (body.action === 'add') {
      sh.appendRow([ body.region, body.name, body.type||'유동대면', '', '', '' ]);
      log_(email,'명단추가',body.name,body.region);
      return reply_({ ok:true });
    }

    if (body.action === 'delete') {
      const row = Number(body.row);
      const nm  = sh.getRange(row,2).getValue();
      sh.deleteRow(row);
      log_(email,'명단삭제',nm,'');
      return reply_({ ok:true });
    }

    return reply_({ ok:false, error:'unknown action' });
  } catch (err) { return reply_({ ok:false, error:String(err) }); }
}

/* ---------- 응답 (JSONP or JSON) ---------- */
function reply_(obj, callback) {
  const json = JSON.stringify(obj);
  if (callback) {
    return ContentService.createTextOutput(callback + '(' + json + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 날짜 유틸 ---------- */
function todayKST_() { return Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM-dd'); }
function formatMD_(v) {
  if (v instanceof Date) return Utilities.formatDate(v,'Asia/Seoul','M/d');
  // 'YYYY-MM-DD' 문자열이면 M/d로
  const s = String(v); const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? (Number(m[2])+'/'+Number(m[3])) : s;
}
function formatISO_(v) {
  if (v instanceof Date) return Utilities.formatDate(v,'Asia/Seoul','yyyy-MM-dd');
  return String(v);
}

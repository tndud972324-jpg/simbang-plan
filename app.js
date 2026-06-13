/* ============================================================
   심방 플랜 — 앱 로직
   ------------------------------------------------------------
   [저장 계층 Store] 만 나중에 Firebase로 교체하면 됩니다.
   현재는 localStorage(내 기기 저장).
   ============================================================ */

/* ===== KST 날짜 유틸 ===== */
// 어떤 기기 시계든 KST(UTC+9) 기준 '오늘 0시'를 구한다.
function kstToday(){
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset()*60000;
  const kst = new Date(utc + 9*3600000);
  return new Date(kst.getFullYear(), kst.getMonth(), kst.getDate());
}
function ymd(s){ const [y,m,d]=s.split("-").map(Number); return new Date(y,m-1,d); }
function daysBetween(a,b){ return Math.round((b-a)/86400000); }
const TODAY = kstToday();

function ddayText(dateStr){
  const diff = daysBetween(TODAY, ymd(dateStr));
  if(diff>0) return {txt:"D-"+diff, past:false};
  if(diff===0) return {txt:"D-DAY", past:false};
  return {txt:"지남", past:true};
}
function fmtTime(ts){
  if(!ts) return "";
  const d=new Date(ts);
  const mm=String(d.getMonth()+1), dd=String(d.getDate());
  const hh=String(d.getHours()).padStart(2,"0"), mi=String(d.getMinutes()).padStart(2,"0");
  return `${mm}/${dd} ${hh}:${mi}`;
}
// 날짜 input용 오늘(KST) YYYY-MM-DD
function isoToday(){
  const t=kstToday();
  return t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0")+"-"+String(t.getDate()).padStart(2,"0");
}

/* ============================================================
   Store — 저장 계층 (이 블록만 Firebase로 교체 가능)
   구조:
     shared        : { taskId: true }              과장·서기 공동
     region[지역]  : { taskId: true }              지역별 독립
     daily[지역]   : { "taskId|date": true }       매일 보고
     updated[지역] : timestamp                      최근 업데이트
============================================================ */
const Store = (() => {
  const KEY = "simbang-store-v1";
  let cache = load();

  function load(){
    try{ return JSON.parse(localStorage.getItem(KEY)) || blank(); }
    catch(_){ return blank(); }
  }
  function blank(){
    const region={}, daily={}, updated={};
    REGIONS.forEach(r=>{ region[r]={}; daily[r]={}; updated[r]=null; });
    return { shared:{}, region, daily, updated };
  }
  function persist(){ try{ localStorage.setItem(KEY, JSON.stringify(cache)); }catch(_){ } }

  return {
    get all(){ return cache; },
    isShared(id){ return !!cache.shared[id]; },
    isRegion(rg,id){ return !!(cache.region[rg] && cache.region[rg][id]); },
    isDaily(rg,id,date){ return !!(cache.daily[rg] && cache.daily[rg][id+"|"+date]); },
    updatedAt(rg){ return cache.updated[rg]; },

    toggleShared(id){
      cache.shared[id] ? delete cache.shared[id] : (cache.shared[id]=true);
      persist();
    },
    toggleRegion(rg,id){
      const m=cache.region[rg]; m[id]?delete m[id]:(m[id]=true);
      cache.updated[rg]=Date.now(); persist();
    },
    toggleDaily(rg,id,date){
      const k=id+"|"+date, m=cache.daily[rg]; m[k]?delete m[k]:(m[k]=true);
      cache.updated[rg]=Date.now(); persist();
    },
  };
})();

/* ===== 상태 ===== */
let activeTab = "전체"; // 전체 / 과장 / 서기 / (지역) / 사고처리 / 심방 명단

/* ============================================================
   SheetAPI — 구글 시트(심방명단) 연동 (CORS 우회)
   읽기: JSONP (script 태그, CORS 안 걸림)
   쓰기: fetch no-cors + text/plain (응답 못 읽지만 시트엔 기록됨)
============================================================ */
const SheetAPI = (() => {
  let roster = [];      // [{row,region,name,type,done,date,memo}]
  let loaded = false;
  let loadError = null;
  let myEmail = null;

  // JSONP 읽기
  function fetchRoster(){
    return new Promise((resolve)=>{
      const cb = "sheetcb_" + Date.now();
      const cleanup = (s)=>{ try{ delete window[cb]; s.remove(); }catch(_){} };
      const timer = setTimeout(()=>{ loadError="TIMEOUT"; loaded=true; resolve(); }, 12000);
      window[cb] = (data)=>{
        clearTimeout(timer);
        if(data && data.ok){ roster=data.rows||[]; myEmail=data.email||null; loaded=true; loadError=null; }
        else { loadError=(data&&data.error)||"unknown"; myEmail=(data&&data.email)||null; loaded=true; }
        const s=document.getElementById(cb); if(s) cleanup(s);
        resolve();
      };
      const s=document.createElement("script");
      s.id=cb; s.src=SHEET_API+"?callback="+cb;
      s.onerror=()=>{ clearTimeout(timer); loadError="LOAD_FAIL"; loaded=true; cleanup(s); resolve(); };
      document.body.appendChild(s);
    });
  }
  // no-cors 쓰기 (응답은 못 읽음 → 낙관적 갱신 후 reload)
  async function post(payload){
    try{
      await fetch(SHEET_API, {
        method:"POST", mode:"no-cors",
        headers:{ "Content-Type":"text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
      });
      return true;
    }catch(err){ return false; }
  }

  return {
    get roster(){ return roster; },
    get loaded(){ return loaded; },
    get error(){ return loadError; },
    get email(){ return myEmail; },
    reload: fetchRoster,
    byRegion(rg){ return roster.filter(p=>p.region===rg); },
    async toggle(row, date){
      await post({action:"toggle", row, date});
      await fetchRoster();
    },
    async setDate(row, date){
      await post({action:"setdate", row, date});
      await fetchRoster();
    },
    async setMemo(row, memo){
      await post({action:"memo", row, memo});
      // 메모는 낙관적 반영(reload 생략 가능하나 일관성 위해 로컬 갱신)
      const p=roster.find(x=>x.row===row); if(p) p.memo=memo;
    },
    async add(region, name, type){
      await post({action:"add", region, name, type});
      await fetchRoster();
    },
    async remove(row){
      await post({action:"delete", row});
      await fetchRoster();
    },
  };
})();

/* ===== 헬퍼: 진행률 계산 (반복형 제외) ===== */
function isCountable(t){ return t.type==="once"; } // 진행률 분모엔 일회성만

function taskDone(t, regionCtx){
  if(t.scope==="shared") return Store.isShared(t.id);
  // region scope
  if(regionCtx) return Store.isRegion(regionCtx, t.id);
  return false;
}

// 단계(goal) 진행률 — 전체 대시보드용: shared는 그대로, region은 7지역 합산
function goalProgress(goalId){
  const ts = TASKS.filter(t=>t.goal===goalId && isCountable(t));
  let done=0, total=0;
  ts.forEach(t=>{
    if(t.scope==="shared"){ total++; if(Store.isShared(t.id)) done++; }
    else { REGIONS.forEach(rg=>{ total++; if(Store.isRegion(rg,t.id)) done++; }); }
  });
  return {done, total};
}

// 단계 상태 배지 (지연/진행/예정/완료)
function goalStatus(goal){
  const {done,total}=goalProgress(goal.id);
  if(total>0 && done===total) return {cls:"done", txt:"완료"};
  const start=ymd(goal.start), end=ymd(goal.end);
  if(TODAY < start) return {cls:"todo", txt:"예정"};
  if(TODAY > end && done<total) return {cls:"late", txt:"지연"};
  return {cls:"doing", txt:"진행 중"};
}

// 지역 진행률 (region scope 일회성만)
function regionProgress(rg){
  const ts=TASKS.filter(t=>t.scope==="region" && isCountable(t));
  const done=ts.filter(t=>Store.isRegion(rg,t.id)).length;
  return {done, total:ts.length};
}

// 지역 경고: 마감일이 지났는데 미완료인 region 업무가 있으면 true
function regionOverdue(rg){
  const ts=TASKS.filter(t=>t.scope==="region" && isCountable(t));
  return ts.some(t=> daysBetween(TODAY, ymd(t.dueEnd))<0 && !Store.isRegion(rg,t.id));
}

// 전체 진행률
function totalProgress(){
  let done=0,total=0,sDone=0,sTotal=0,rDone=0,rTotal=0;
  TASKS.filter(isCountable).forEach(t=>{
    if(t.scope==="shared"){ sTotal++; total++; if(Store.isShared(t.id)){sDone++;done++;} }
    else { REGIONS.forEach(rg=>{ rTotal++; total++; if(Store.isRegion(rg,t.id)){rDone++;done++;} }); }
  });
  return {done,total,sDone,sTotal,rDone,rTotal};
}

/* ===== 사이드바 ===== */
function renderSidebar(){
  const sb=document.getElementById("sidebar");
  const navBtn=(tab,label,opts={})=>{
    const cls=["nav-item"];
    if(opts.region) cls.push("region");
    if(tab===activeTab) cls.push("on");
    let mini="";
    if(opts.region){
      const p=regionProgress(tab); mini=`<span class="mini">${p.done}/${p.total}</span>`;
    }else if(tab==="과장"||tab==="서기"){
      const ts=TASKS.filter(t=>t.scope==="shared"&&t.roles.includes(tab)&&isCountable(t));
      const d=ts.filter(t=>Store.isShared(t.id)).length;
      mini=`<span class="mini">${d}/${ts.length}</span>`;
    }
    const dot=(tab==="전체"||tab==="사고처리 관리")?"":`<span class="dot"></span>`;
    return `<button class="${cls.join(" ")}" data-tab="${tab}">${dot}<span>${label}</span>${mini}</button>`;
  };
  sb.innerHTML = `
    <div class="sb-brand">
      <div class="eyebrow">시몬지파 청년회 심방과</div>
      <h1>총동원 예배 심방 플랜</h1>
    </div>
    ${navBtn("전체","전체 현황")}
    <div class="sb-sec">담당</div>
    ${navBtn("과장","과장")}
    ${navBtn("서기","서기")}
    <div class="sb-sec">지역 팀장</div>
    ${REGIONS.map(r=>navBtn(r,r,{region:true})).join("")}
    <div class="nav-divider"></div>
    ${navBtn("사고처리 관리","사고처리 관리")}
  `;
  sb.querySelectorAll(".nav-item").forEach(b=>{
    b.addEventListener("click",()=>{ activeTab=b.dataset.tab; closeNav(); renderAll();
      document.getElementById("main").scrollTo?.({top:0}); window.scrollTo({top:0,behavior:"smooth"}); });
  });
}

/* ===== D-day 행 ===== */
function ddayRow(){
  return `<div class="dday-row">${MILESTONES.map(m=>{
    const {txt,past}=ddayText(m.date);
    return `<div class="dday${m.emphasis?" emph":""}">
      <div class="dd-label">${m.label}</div>
      <div class="dd-num${past?" past":""}">${txt}</div>
      <div class="dd-sub">${m.sub}</div>
    </div>`;
  }).join("")}</div>`;
}

/* ===== 간트차트 ===== */
function gantt(){
  const S=ymd(PLAN_START), E=ymd(PLAN_END);
  const span=daysBetween(S,E);
  const L=150, R=20, W=720, plotW=W-L-R;
  const x=dateStr=>L + (daysBetween(S,ymd(dateStr))/span)*plotW;
  const rowH=30, top=34;
  const H=top + GOALS.length*rowH + 24;

  // 분기선
  const marks=[{d:"2026-06-21",l:"6/21"},{d:"2026-07-01",l:"7/1"},{d:"2026-07-26",l:"7/26"}];
  const markSvg=marks.map(mk=>{
    const xx=x(mk.d);
    return `<line x1="${xx}" y1="${top-8}" x2="${xx}" y2="${top+GOALS.length*rowH}" stroke="var(--line-2)" stroke-width="1" stroke-dasharray="3 3"/>
      <text x="${xx}" y="${top-12}" font-size="10" text-anchor="middle" fill="var(--ink-3)">${mk.l}</text>`;
  }).join("");

  // 오늘선
  let todaySvg="";
  if(TODAY>=S && TODAY<=E){
    const tx=L + (daysBetween(S,TODAY)/span)*plotW;
    todaySvg=`<line x1="${tx}" y1="${top-8}" x2="${tx}" y2="${top+GOALS.length*rowH}" stroke="var(--terra)" stroke-width="1.5"/>
      <circle cx="${tx}" cy="${top-8}" r="3" fill="var(--terra)"/>
      <text x="${tx+5}" y="${top-10}" font-size="9.5" fill="var(--terra)">오늘</text>`;
  }

  const rows=GOALS.map((g,i)=>{
    const y=top + i*rowH;
    const bx=x(g.start), bw=Math.max(x(g.end)-bx+(plotW/span),6);
    let bar=`<rect x="${bx}" y="${y+6}" width="${bw}" height="14" rx="4" fill="var(--green)" opacity="${g.open?0.85:0.8}"/>`;
    // 점선 준비구간
    let dashed="";
    if(g.dashedStart){
      const dx=x(g.dashedStart), dw=Math.max(x(g.dashedEnd)-dx,4);
      dashed=`<rect x="${dx}" y="${y+6}" width="${dw}" height="14" rx="4" fill="none" stroke="var(--green-soft)" stroke-width="1" stroke-dasharray="4 2" opacity="0.8"/>`;
    }
    // 열린 막대 화살표
    let openArrow="";
    if(g.open){
      const ex=bx+bw;
      openArrow=`<path d="M${ex-1},${y+8} l6,5 l-6,5 z" fill="var(--green)" opacity="0.85"/>`;
    }
    return `<g>
      <text x="${L-12}" y="${y+17}" font-size="11.5" text-anchor="end" fill="var(--ink)">${g.name}</text>
      ${dashed}${bar}${openArrow}
    </g>`;
  }).join("");

  return `<div class="card">
    <div class="card-title">타임라인</div>
    <div class="gantt-wrap">
      <svg class="gantt" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin meet">
        ${markSvg}${todaySvg}${rows}
      </svg>
    </div>
  </div>`;
}

/* ===== 체크박스 SVG ===== */
const CHECK=`<svg width="12" height="10" viewBox="0 0 12 10" fill="none"><path d="M1 5L4.5 8.5L11 1" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function rolesHtml(roles){ return roles.map(r=>`<span class="rp">${r}</span>`).join(""); }

/* ===== 태스크 카드 (일회성) ===== */
function taskCard(t, ctx){
  // ctx: null(shared 탭) 또는 지역명
  const isShared=t.scope==="shared";
  const clickable = isShared || (ctx && REGIONS.includes(ctx));
  const done = isShared ? Store.isShared(t.id) : (ctx?Store.isRegion(ctx,t.id):false);
  const period = t.dueStart===t.dueEnd ? fmtMD(t.dueStart) : fmtMD(t.dueStart)+"~"+fmtMD(t.dueEnd,true);
  const onclick = clickable ? `data-act="toggle" data-id="${t.id}" data-scope="${t.scope}" data-ctx="${ctx||""}"` : "";
  return `<div class="task${done?" done":""}${clickable?" clickable":" readonly"}" ${onclick}>
    <div class="cb${done?" on":""}">${done?CHECK:""}</div>
    <div class="t-body">
      <div class="t-title">${t.title}</div>
      ${!done?`<div class="t-note">${t.note}</div>`:""}
    </div>
    <div class="t-meta">
      <span class="t-date">${period}</span>
      <div class="t-roles">${rolesHtml(t.roles)}</div>
    </div>
  </div>`;
}
function fmtMD(s, short){ const [,m,d]=s.split("-"); return `${+m}/${+d}`; }

/* ===== 매일 보고 카드 ===== */
function dailyCard(t, ctx){
  const cells=t.dailyDates.map(date=>{
    const dd=ymd(date);
    const on=ctx?Store.isDaily(ctx,t.id,date):false;
    const isToday=daysBetween(TODAY,dd)===0;
    const isPast=dd<TODAY;
    const clickable = ctx && REGIONS.includes(ctx);
    const cls=["dcell"];
    if(isToday) cls.push("today");
    else if(isPast && !on) cls.push("past");
    if(clickable) cls.push("clickable");
    const [,m,d]=date.split("-");
    const click=clickable?`data-act="daily" data-id="${t.id}" data-ctx="${ctx}" data-date="${date}"`:"";
    return `<div class="${cls.join(" ")}" ${click}>
      <span class="dc-day">${+m}/${+d}</span>
      <span class="dc-box${on?" on":""}">${on?CHECK:""}</span>
    </div>`;
  }).join("");
  return `<div class="daily">
    <div class="daily-head">
      <div class="t-body">
        <div class="t-title">${t.title}</div>
        <div class="t-note">${t.note}</div>
      </div>
      <div class="t-meta"><div class="t-roles">${rolesHtml(t.roles)}</div></div>
    </div>
    <div class="daily-cells">${cells}</div>
  </div>`;
}

/* ===== 목표별 섹션 렌더 ===== */
function goalSections(taskList, ctx){
  const sections=[];
  GOALS.forEach(g=>{
    const ts=taskList.filter(t=>t.goal===g.id);
    if(!ts.length) return;
    sections.push(renderGoalSec(g.name, g.start, g.end, ts, ctx, g.id));
  });
  // 장기 과제
  const longTs=taskList.filter(t=>t.goal==="long");
  if(longTs.length) sections.push(renderGoalSec("장기 과제","","",longTs,ctx,"long"));
  return sections.join("");
}
function renderGoalSec(name, start, end, ts, ctx, gid){
  let done,total;
  if(ctx && REGIONS.includes(ctx)){
    const once=ts.filter(isCountable);
    done=once.filter(t=>Store.isRegion(ctx,t.id)).length; total=once.length;
  }else{
    const once=ts.filter(isCountable);
    done=once.filter(t=>Store.isShared(t.id)).length; total=once.length;
  }
  const period = start? (fmtMD(start)+(start!==end?"~"+fmtMD(end):"")) : "병행";
  const body=ts.map(t=> t.type==="daily" ? dailyCard(t,ctx) : taskCard(t,ctx)).join("");
  return `<div class="goal-sec">
    <div class="goal-head">
      <span class="gh-dot"></span>
      <span class="gh-name">${name}</span>
      <span class="gh-period">${period}</span>
      ${total>0?`<span class="gh-ct">${done}/${total}</span>`:""}
    </div>
    ${body}
  </div>`;
}

/* ===== 화면: 전체 대시보드 ===== */
function viewDashboard(){
  const tp=totalProgress();
  const pct = tp.total? Math.round(tp.done/tp.total*100):0;

  // 단계별 — 큰 퍼센트 + 막대바
  const goalRows=GOALS.map(g=>{
    const {done,total}=goalProgress(g.id);
    const st=goalStatus(g);
    const p=total?Math.round(done/total*100):0;
    return `<div class="grow">
      <div class="grow-top">
        <span class="grow-name">${g.name}</span>
        <span class="badge ${st.cls}">${st.txt}</span>
        <span class="grow-cnt">${done}/${total}</span>
      </div>
      <div class="grow-bot">
        <span class="grow-pct${p===100?' full':''}">${p}<small>%</small></span>
        <span class="prog-track lg"><span class="prog-fill" style="width:${p}%"></span></span>
      </div>
    </div>`;
  }).join("");

  // 지역별
  const regionRows=REGIONS.map(rg=>{
    const {done,total}=regionProgress(rg);
    const p=total?Math.round(done/total*100):0;
    const upd=Store.updatedAt(rg);
    const overdue = regionOverdue(rg);
    return `<div class="row">
      <span class="nm clickable" data-act="goto" data-tab="${rg}">${rg}${overdue?' <span style="color:var(--terra)">⚠</span>':''}</span>
      <span class="bar"><span class="prog-track"><span class="prog-fill" style="width:${p}%${overdue?';background:var(--terra)':''}"></span></span></span>
      <span class="ct">${done}/${total}</span>
      <span class="upd">${upd?fmtTime(upd):"–"}</span>
    </div>`;
  }).join("");

  // 주의할 일 (지연 + 임박)
  const alerts=[];
  // 임박 = 마감일이 오늘~3일 내. 단 기간이 매우 긴(7일 초과) 업무는 임박 대상에서 제외(장기 과제 등)
  const SOON_DAYS=3;
  TASKS.filter(isCountable).forEach(t=>{
    const end=ymd(t.dueEnd), start=ymd(t.dueStart);
    const dueIn=daysBetween(TODAY,end);          // 마감까지 남은 일수
    const window=daysBetween(start,end);          // 업무 기간 길이
    const isLongRunning = window>7;               // 장기 과제류
    const soon = !isLongRunning && dueIn>=0 && dueIn<=SOON_DAYS;
    if(t.scope==="shared"){
      if(!Store.isShared(t.id)){
        if(dueIn<0) alerts.push({t, kind:"late"});
        else if(soon) alerts.push({t, kind:"soon"});
      }
    }else{
      const lateRegions=REGIONS.filter(rg=>!Store.isRegion(rg,t.id));
      if(dueIn<0 && lateRegions.length) alerts.push({t, kind:"late", regions:lateRegions});
      else if(soon && lateRegions.length) alerts.push({t, kind:"soon", regions:lateRegions});
    }
  });
  alerts.sort((a,b)=> (a.kind==="late"?0:1)-(b.kind==="late"?0:1));
  const alertHtml = alerts.length? alerts.map(a=>{
    const meta = a.regions
      ? `${fmtMD(a.t.dueEnd)} 기한 · 미완료 ${a.regions.length}개 지역 (${a.regions.join("·")})`
      : `${fmtMD(a.t.dueEnd)} 기한 · ${a.t.roles.join("·")}`;
    return `<div class="alert-item">
      <span class="alert-tag ${a.kind}">${a.kind==="late"?"지연":"임박"}</span>
      <div><div class="at-title">${a.t.title}</div><div class="at-meta">${meta}</div></div>
    </div>`;
  }).join("") : `<div class="empty">지연되거나 임박한 일이 없어요.</div>`;

  return `
    ${ddayRow()}
    <div class="card">
      <div class="card-title">전체 진행률</div>
      <div class="bigprog">
        <span class="pct">${pct}%</span>
        <span class="cnt">${tp.done} / ${tp.total} 완료</span>
        <span class="split">공동 ${tp.sDone}/${tp.sTotal} · 지역 합산 ${tp.rDone}/${tp.rTotal}</span>
      </div>
      <span class="prog-track"><span class="prog-fill" style="width:${pct}%"></span></span>
    </div>
    <div class="card">
      <div class="card-title">단계별 진행 현황</div>
      ${goalRows}
    </div>
    <div class="card">
      <div class="card-title">지역별 진행 현황 · 최근 업데이트</div>
      ${regionRows}
    </div>
    <div class="card">
      <div class="card-title">지금 주의할 일</div>
      ${alertHtml}
    </div>
    ${rosterSummaryCard()}
    <div class="footer-note">전체 현황은 일회성 업무 기준 · 매일/매주 반복 업무는 각 담당 탭에서 체크</div>
  `;
}

/* 대시보드용 — 심방 명단 지역별 집계 카드 */
function rosterSummaryCard(){
  if(!SheetAPI.loaded){
    SheetAPI.reload().then(renderAll);
    return `<div class="card"><div class="card-title">심방 명단 진행</div><div class="empty">명단 불러오는 중...</div></div>`;
  }
  if(SheetAPI.error){
    return ""; // 에러면 카드 숨김(지역 탭에서 안내)
  }
  const roster=SheetAPI.roster;
  if(!roster.length){
    return `<div class="card"><div class="card-title">심방 명단 진행</div><div class="empty">아직 등록된 명단이 없어요. 각 지역 탭 → 명단에서 추가하세요.</div></div>`;
  }
  const rows=REGIONS.map(rg=>{
    const ppl=roster.filter(p=>p.region===rg);
    const done=ppl.filter(p=>p.done).length;
    const p=ppl.length?Math.round(done/ppl.length*100):0;
    return `<div class="row">
      <span class="nm clickable" data-act="goto-roster" data-tab="${rg}">${rg}</span>
      <span class="bar"><span class="prog-track"><span class="prog-fill" style="width:${p}%"></span></span></span>
      <span class="ct">${done}/${ppl.length}</span>
    </div>`;
  }).join("");
  const total=roster.length, totDone=roster.filter(p=>p.done).length;
  return `<div class="card">
    <div class="card-title">심방 명단 진행 · 전체 ${totDone}/${total}명</div>
    ${rows}
  </div>`;
}

/* ===== 화면: 과장/서기 (공동 업무 + 간트) ===== */
function viewShared(role){
  const ts=TASKS.filter(t=>t.scope==="shared" && t.roles.includes(role));
  return `${ddayRow()}${gantt()}${goalSections(ts,null)}
    <div class="footer-note">${role} 담당 공동 업무 · 체크하면 모든 기기에 동일하게 반영(예정)</div>`;
}

/* ===== 화면: 지역 팀장 — [업무]/[명단] 서브탭 ===== */
let regionSub = "업무"; // 업무 / 명단

function viewRegion(rg){
  const sub = `
    <div class="subtabs">
      <button class="subtab${regionSub==="업무"?" on":""}" data-act="subtab" data-sub="업무">업무</button>
      <button class="subtab${regionSub==="명단"?" on":""}" data-act="subtab" data-sub="명단">명단</button>
    </div>`;
  let content;
  if(regionSub==="명단"){
    content = rosterSection(rg);
  }else{
    const ts=TASKS.filter(t=>t.scope==="region");
    content = goalSections(ts,rg) +
      `<div class="footer-note">${rg} 지역 전용 · 여기서 체크한 내용은 ${rg}에만 저장돼요</div>`;
  }
  return `${ddayRow()}${sub}${content}`;
}

/* 특정 지역의 심방 명단 섹션 (날짜 달력 + 메모 펼치기) */
let openMemoRow = null; // 현재 펼쳐진 메모 줄

function rosterSection(rg){
  if(!SheetAPI.loaded){
    SheetAPI.reload().then(renderAll);
    return `<div class="card"><div class="empty">명단을 불러오는 중...</div></div>`;
  }
  if(SheetAPI.error){
    let msg = SheetAPI.error;
    if(msg==="NO_LOGIN"||msg==="LOAD_FAIL") msg="구글 로그인이 필요해요. 구글 계정으로 로그인된 상태로 사이트를 다시 열어주세요.";
    else if(msg==="NOT_ALLOWED") msg=`접근 권한이 없는 계정이에요 (${SheetAPI.email||"이메일 미상"}). 관리자(서기)에게 등록을 요청하세요.`;
    else if(msg==="TIMEOUT") msg="명단 서버 응답이 없어요. 잠시 후 다시 시도해주세요.";
    return `<div class="card"><div class="empty" style="color:var(--terra)">⚠ ${msg}</div>
      <div style="text-align:center;margin-top:10px"><button class="rn-addbtn" data-act="roster-retry">다시 시도</button></div></div>`;
  }

  const people = SheetAPI.roster.filter(p=>p.region===rg);
  const done = people.filter(p=>p.done).length;
  const todayStr = isoToday();

  const rows = people.length ? people.map(p=>{
    const memoOpen = openMemoRow===p.row;
    const hasMemo = p.memo && p.memo.trim();
    const dateVal = p.done ? (p.dateISO||"") : "";
    return `<div class="rname${p.done?" done":""}">
      <div class="rn-main">
        <div class="cb${p.done?" on":""}" data-act="roster-toggle" data-row="${p.row}">${p.done?CHECK:""}</div>
        <span class="rn-name">${p.name}</span>
        <span class="rn-type">${p.type}</span>
        ${p.done
          ? `<input type="date" class="rn-dateinput" value="${dateVal||todayStr}" data-act="roster-date" data-row="${p.row}">`
          : `<span class="rn-dateplaceholder">미심방</span>`}
        <button class="rn-memo${hasMemo?" has":""}" data-act="roster-memo" data-row="${p.row}" title="메모">✎</button>
        <button class="rn-del" data-act="roster-del" data-row="${p.row}" title="삭제">✕</button>
      </div>
      ${memoOpen?`<div class="rn-memobox">
        <textarea class="rn-memoinput" data-act="roster-memo-input" data-row="${p.row}" placeholder="메모 입력 (다른 곳을 누르면 저장)">${p.memo||""}</textarea>
      </div>`:""}
    </div>`;
  }).join("") : `<div class="empty" style="padding:8px 0">아직 명단이 없어요. 아래에서 추가하세요.</div>`;

  return `<div class="card">
    <div class="goal-head" style="padding-top:0">
      <span class="gh-dot"></span>
      <span class="gh-name">${rg} 심방 명단</span>
      <span class="gh-ct">${done}/${people.length} 완료</span>
    </div>
    ${rows}
    <div class="rn-add">
      <input class="rn-input" id="add-name-${rg}" placeholder="이름 추가" />
      <select class="rn-sel" id="add-type-${rg}">
        <option value="유동대면">유동대면</option>
        <option value="장기줌예배자">장기줌예배자</option>
      </select>
      <button class="rn-addbtn" data-act="roster-add" data-region="${rg}">추가</button>
    </div>
    <div class="footer-note">체크·날짜·메모는 구글 시트에 실시간 저장 · 모든 기기·팀원 공유</div>
  </div>`;
}

/* ===== 화면: 사고처리 관리 ===== */
function viewDelinquency(){
  const stages=DELINQUENCY.stages.map(s=>`
    <div class="delq-stage">
      <span class="ds-bar" style="background:${s.tone}"></span>
      <span class="ds-month">${s.month}</span>
      <span class="ds-action">${s.action}</span>
    </div>`).join("");
  return `
    <div class="card">
      <div class="card-title">결석 → 사고처리 단계</div>
      <p class="delq-intro">${DELINQUENCY.intro}</p>
      ${stages}
      <div class="delq-note">1차 버전은 단계 안내판입니다. 다음 단계에서 출결 데이터를 연동해, 단계별 실제 명단을 자동으로 띄우도록 고도화할 예정이에요.</div>
    </div>`;
}

/* ===== 페이지 헤드 ===== */
function pageHead(){
  const map={
    "전체":{e:"대시보드", h:"전체 현황", d:"6/21 · 7/26 총동원 예배 — 유동 대면예배자 + 장기 줌예배자 대면 전환"},
    "과장":{e:"담당", h:"과장", d:"방향·기준 수립, 지시, 보고 취합"},
    "서기":{e:"담당", h:"서기", d:"명단 정리·출결 추출·집계·기록 (과장 업무 지원)"},
    "사고처리 관리":{e:"별도 관리", h:"사고처리 관리", d:"결석 단계별 관리 — 3개월 차기 전 선제 대응"},
  };
  let info=map[activeTab];
  if(!info && REGIONS.includes(activeTab)){
    info={e:"지역 팀장", h:activeTab+" 지역", d:"팀장·구역장 업무 — 이 지역 것만 따로 체크"};
  }
  return `<div class="page-head">
    <div class="eyebrow">${info.e}</div>
    <h2>${info.h}</h2>
    <div class="desc">${info.d}</div>
  </div>`;
}

/* ===== 렌더 디스패치 ===== */
function renderMain(){
  let body;
  if(activeTab==="전체") body=viewDashboard();
  else if(activeTab==="과장"||activeTab==="서기") body=viewShared(activeTab);
  else if(activeTab==="사고처리 관리") body=viewDelinquency();
  else if(REGIONS.includes(activeTab)) body=viewRegion(activeTab);
  else body=viewDashboard();
  document.getElementById("main").innerHTML = pageHead()+body;
  bindMain();
}

function bindMain(){
  const main=document.getElementById("main");
  main.querySelectorAll('[data-act="toggle"]').forEach(el=>{
    el.addEventListener("click",()=>{
      const {id,scope,ctx}=el.dataset;
      if(scope==="shared") Store.toggleShared(id);
      else if(ctx) Store.toggleRegion(ctx,id);
      renderAll();
    });
  });
  main.querySelectorAll('[data-act="daily"]').forEach(el=>{
    el.addEventListener("click",()=>{
      const {id,ctx,date}=el.dataset;
      Store.toggleDaily(ctx,id,date);
      renderAll();
    });
  });
  main.querySelectorAll('[data-act="goto"]').forEach(el=>{
    el.addEventListener("click",()=>{ activeTab=el.dataset.tab; renderAll(); window.scrollTo({top:0,behavior:"smooth"}); });
  });
  // 대시보드 명단 집계 → 해당 지역 명단 서브탭으로
  main.querySelectorAll('[data-act="goto-roster"]').forEach(el=>{
    el.addEventListener("click",()=>{ activeTab=el.dataset.tab; regionSub="명단"; renderAll(); window.scrollTo({top:0,behavior:"smooth"}); });
  });
  // 지역 서브탭 [업무]/[명단]
  main.querySelectorAll('[data-act="subtab"]').forEach(el=>{
    el.addEventListener("click",()=>{ regionSub=el.dataset.sub; renderMain(); });
  });
  // 명단 새로고침 재시도
  main.querySelectorAll('[data-act="roster-retry"]').forEach(el=>{
    el.addEventListener("click", async ()=>{ await SheetAPI.reload(); renderAll(); });
  });
  // 심방 명단 — 개인 체크 (체크 시 오늘 날짜로)
  main.querySelectorAll('[data-act="roster-toggle"]').forEach(el=>{
    el.addEventListener("click", async ()=>{
      const row=Number(el.dataset.row);
      const p=SheetAPI.roster.find(x=>x.row===row);
      const newDate = (p && p.done) ? "" : isoToday(); // 체크 시 오늘
      await SheetAPI.toggle(row, newDate);
      renderAll();
    });
  });
  // 심방 명단 — 날짜 변경
  main.querySelectorAll('[data-act="roster-date"]').forEach(el=>{
    el.addEventListener("change", async ()=>{
      await SheetAPI.setDate(Number(el.dataset.row), el.value);
      renderAll();
    });
    el.addEventListener("click", e=>e.stopPropagation());
  });
  // 심방 명단 — 메모 펼치기
  main.querySelectorAll('[data-act="roster-memo"]').forEach(el=>{
    el.addEventListener("click",(ev)=>{
      ev.stopPropagation();
      const row=Number(el.dataset.row);
      openMemoRow = (openMemoRow===row) ? null : row;
      renderMain();
      // 펼친 직후 입력칸 포커스
      const ta=document.querySelector('.rn-memoinput[data-row="'+row+'"]');
      if(ta) ta.focus();
    });
  });
  // 심방 명단 — 메모 입력(포커스 빠지면 저장)
  main.querySelectorAll('[data-act="roster-memo-input"]').forEach(el=>{
    el.addEventListener("blur", async ()=>{
      await SheetAPI.setMemo(Number(el.dataset.row), el.value);
    });
  });
  // 심방 명단 — 사람 추가
  main.querySelectorAll('[data-act="roster-add"]').forEach(el=>{
    el.addEventListener("click", async ()=>{
      const rg=el.dataset.region;
      const nameEl=document.getElementById("add-name-"+rg);
      const typeEl=document.getElementById("add-type-"+rg);
      const name=(nameEl.value||"").trim();
      if(!name){ nameEl.focus(); return; }
      el.textContent="추가 중..."; el.disabled=true;
      await SheetAPI.add(rg, name, typeEl.value);
      renderAll();
    });
  });
  // 심방 명단 — 사람 삭제
  main.querySelectorAll('[data-act="roster-del"]').forEach(el=>{
    el.addEventListener("click", async (ev)=>{
      ev.stopPropagation();
      if(!confirm("이 사람을 명단에서 삭제할까요?")) return;
      await SheetAPI.remove(Number(el.dataset.row));
      renderAll();
    });
  });
}

function renderAll(){ renderSidebar(); renderMain(); }

/* ===== 모바일 네비 ===== */
function openNav(){ document.getElementById("app").classList.add("nav-open"); }
function closeNav(){ document.getElementById("app").classList.remove("nav-open"); }
document.getElementById("menuToggle").addEventListener("click",openNav);
document.getElementById("scrim").addEventListener("click",closeNav);

/* ===== 시작 ===== */
renderAll();

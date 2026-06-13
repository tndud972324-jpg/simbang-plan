/* ============================================================
   심방과 총동원 예배 심방 플랜 — 데이터 정의
   ------------------------------------------------------------
   업무 추가·수정은 이 파일만 편집하면 됩니다.
   - SHEET_API : 구글 시트 연동 주소 (Apps Script 웹앱 URL)
   - REGIONS : 지역 7개
   - MILESTONES : 상단 D-day 카드 (KST 자동 계산)
   - GOALS : 간트차트 / 대시보드용 상위 목표 7개 + 기간
   - TASKS : 실제 체크리스트 항목 30개
   - DELINQUENCY : 사고처리 관리 안내판 단계 정의
   ============================================================ */

/* 구글 시트 연동 주소 (심방명단 Apps Script 웹앱) */
const SHEET_API = "https://script.google.com/macros/s/AKfycbxoqUyLaVZslixHhyeufpXhIYiET0Agf1BgSoqGhPIfbc6iw-888aK2ed10fKA7aDVLVw/exec";

/* 기준 기간 (KST) */
const PLAN_START = "2026-06-13";
const PLAN_END   = "2026-07-27";

/* 지역 7개 */
const REGIONS = ["화정", "대학", "상암", "명동", "새소망", "완성", "새신자"];

/* 상단 D-day 카드 — 3개 분기점 (7/1만 강조) */
const MILESTONES = [
  { date: "2026-06-21", label: "6/21 총동원", sub: "1차 대면 끌어내기", emphasis: false },
  { date: "2026-07-01", label: "7/1 줌 폐지", sub: "결석 카운트 시작", emphasis: true  },
  { date: "2026-07-26", label: "7/26 총동원", sub: "2차 대면 집중",   emphasis: false },
];

/* 상위 목표 7개 — 간트차트 좌측 축 + 대시보드 단계별 현황
   start/end = 막대 기간. dashed = 점선 구간(준비기간) 있으면 지정 */
const GOALS = [
  { id: "g1", name: "기준·명단·방식 갖추기",      start: "2026-06-13", end: "2026-06-13" },
  { id: "g2", name: "심방 대상 확정",             start: "2026-06-14", end: "2026-06-15" },
  { id: "g3", name: "6/21 참석 심방",            start: "2026-06-16", end: "2026-06-21" },
  { id: "g4", name: "6/21 결과분석·7/26 준비",   start: "2026-06-22", end: "2026-06-30" },
  { id: "g5", name: "장기 줌예배자 심방",         start: "2026-06-16", end: "2026-07-26" },
  { id: "g6", name: "상시 운영(출석·결석 관리)",  start: "2026-07-01", end: "2026-07-27",
    dashedStart: "2026-06-25", dashedEnd: "2026-07-01", open: true },
  { id: "g7", name: "7/26 집중·마무리",          start: "2026-07-19", end: "2026-07-27" },
];

/* 역할 정의 */
const ROLE_SHARED = ["과장", "서기"];   // 공동 저장 (누가 체크해도 모두 반영)
const ROLE_REGION = ["팀장", "구역장"]; // 지역별 독립 저장

/* 업무 30개
   - goal   : 소속 상위 목표 id
   - scope  : "shared"(과장·서기 공동) / "region"(지역별 독립)
   - type   : "once"(일회성) / "daily"(매일 반복)
   - roles  : 담당 역할
   - dueStart/dueEnd : 기한 (지연 판정용, KST)
   - dailyDates : type=daily 일 때 날짜칸 목록
*/
const TASKS = [
  /* g1 — 기준·명단·방식 (6/13) */
  { id:"t1", goal:"g1", scope:"shared", type:"once", roles:["과장","서기"],
    title:"예외 대상자 조사 결과 취합",
    note:"팀장들께 요청한 '우리 지역 예외 대상자(해외·지방·핍박·거동 불가·직장)' 조사 결과를 오늘 안에 받아 하나로 모으기",
    dueStart:"2026-06-13", dueEnd:"2026-06-13" },
  { id:"t2", goal:"g1", scope:"shared", type:"once", roles:["서기"],
    title:"장기 줌예배자 명단 Cowork로 추출",
    note:"텔레그램에서 받은 출결 파일을 Cowork로 분석 → 오래 대면 안 나온 장기 줌예배자(약 300명) 명단 추려내기",
    dueStart:"2026-06-13", dueEnd:"2026-06-13" },
  { id:"t3", goal:"g1", scope:"shared", type:"once", roles:["과장"],
    title:"출석 데이터 파악 방식 확정",
    note:"자체 웹앱은 API 없고 이름 마스킹 → 엑셀 내려받아 분석하는 방식으로 확정",
    dueStart:"2026-06-13", dueEnd:"2026-06-13" },
  { id:"t4", goal:"g1", scope:"shared", type:"once", roles:["과장"],
    title:"심방 목표 재공지",
    note:"'6/21에만'이 아니라 '7/1부터 고정 대면', 6/21은 그 시작점 — 팀장 전체 공지",
    dueStart:"2026-06-13", dueEnd:"2026-06-13" },

  /* g2 — 심방 대상 확정 (6/14~15) */
  { id:"t5", goal:"g2", scope:"shared", type:"once", roles:["과장"],
    title:"예외 대상 기준 확정",
    note:"해외·지방·핍박·거동 불가·직장 등 어디까지 예외로 볼지 세부 기준 확정",
    dueStart:"2026-06-14", dueEnd:"2026-06-14" },
  { id:"t6", goal:"g2", scope:"region", type:"once", roles:["팀장"],
    title:"유동 대면예배자(심방 대상자) 명단 취합 지시",
    note:"유동 대면예배자 명단은 구역장이 파악 → 팀장이 '우리 지역 유동 대면예배자(심방 대상자) 정리해 올려주세요' 지시하고 취합",
    dueStart:"2026-06-14", dueEnd:"2026-06-14" },
  { id:"t7", goal:"g2", scope:"shared", type:"once", roles:["서기"],
    title:"예외 제외한 심방 대상자 최종 명단 정리",
    note:"팀장이 올린 유동 95명 + 과장이 추린 장기 줌예배자 300명 합치고, 예외 대상자 빼서 실제 심방할 최종 명단 확정",
    dueStart:"2026-06-14", dueEnd:"2026-06-15" },
  { id:"t8", goal:"g2", scope:"shared", type:"once", roles:["과장"],
    title:"심방 메시지 두 버전 작성",
    note:"줌 폐지 정책 인지자 / 미인지자용 — 압박 아닌 초대 프레임",
    dueStart:"2026-06-14", dueEnd:"2026-06-14" },
  { id:"t9", goal:"g2", scope:"shared", type:"once", roles:["과장"],
    title:"기준·메시지 팀장 전체 공유",
    note:"유동 95명 + 장기 줌예배자 300명 병행 심방 착수 요청",
    dueStart:"2026-06-15", dueEnd:"2026-06-15" },

  /* g3 — 6/21 참석 심방 (6/16~21) */
  { id:"t10", goal:"g3", scope:"region", type:"once", roles:["구역장","팀장"],
    title:"유동 대면 95명 1차 심방",
    note:"전화·카톡·방문 — 6/21 참석 + 7/1 이후 고정 대면 합의",
    dueStart:"2026-06-16", dueEnd:"2026-06-20" },
  { id:"t11", goal:"g3", scope:"region", type:"once", roles:["구역장","팀장"],
    title:"장기 줌예배자 첫 접촉",
    note:"안부부터 — 7/26 심방으로 이어질 첫 연결",
    dueStart:"2026-06-16", dueEnd:"2026-06-20" },
  { id:"t12", goal:"g3", scope:"region", type:"once", roles:["팀장"],
    title:"어려운 케이스 팀장 직접 처리",
    note:"구역장이 어려워하는 분은 팀장·임원·친분자 연결",
    dueStart:"2026-06-16", dueEnd:"2026-06-20" },
  { id:"t13", goal:"g3", scope:"region", type:"daily", roles:["팀장"],
    title:"매일 저녁 현황 서기 보고",
    note:"대상 = 유동 대면 95명 + 첫 접촉 중인 장기 줌예배자. 상태별: 연락됨 / 미응답 / 불참 / 재연락 예정",
    dailyDates:["2026-06-16","2026-06-17","2026-06-18","2026-06-19","2026-06-20"] },
  { id:"t14", goal:"g3", scope:"region", type:"once", roles:["구역장","팀장"],
    title:"확답자 재확인",
    note:"6/21에 오겠다고 확답한 분들 6/19부터 한 번 더 확인",
    dueStart:"2026-06-19", dueEnd:"2026-06-20" },
  { id:"t15", goal:"g3", scope:"region", type:"once", roles:["팀장"],
    title:"타겟 인원 참석 여부 기록 (6/21 당일)",
    note:"6/21을 위해 심방으로 타겟했던 인원(유동 95명 + 첫 접촉한 장기 줌예배자)이 실제 왔는지, 일반 출석과 구분해 기록 (※ 기록 방식은 앱/종이 중 정해야 함)",
    dueStart:"2026-06-21", dueEnd:"2026-06-21" },

  /* g4 — 6/21 결과분석·7/26 준비 (6/22~30) */
  { id:"t16", goal:"g4", scope:"shared", type:"once", roles:["과장","서기"],
    title:"6/21 결과 분석 — 출석 vs 불참 사유",
    note:"유동 95명 전환율 확인 → 7/26 타겟 재분류",
    dueStart:"2026-06-22", dueEnd:"2026-06-22" },
  { id:"t17", goal:"g4", scope:"region", type:"once", roles:["구역장","팀장"],
    title:"6/21 불참자 즉시 재접촉",
    note:"7/1부터 결석 카운트 시작 — 지금이 마지막 골든타임",
    dueStart:"2026-06-22", dueEnd:"2026-06-24" },
  { id:"t18", goal:"g4", scope:"shared", type:"once", roles:["서기"],
    title:"예외 대상자 최종 확정 + 별도 리스트",
    note:"심방 대상에서 분리 → 별도 상황 모니터링으로 전환",
    dueStart:"2026-06-22", dueEnd:"2026-06-24" },
  { id:"t19", goal:"g4", scope:"shared", type:"once", roles:["서기","과장"],
    title:"주간 출석 집계 체계 구축",
    note:"엑셀 받아 모아 정리하는 흐름 확립 (7/1 가동 준비)",
    dueStart:"2026-06-25", dueEnd:"2026-06-30" },
  { id:"t20", goal:"g4", scope:"shared", type:"once", roles:["과장"],
    title:"7/26 목표 인원 지역별 재확정",
    note:"예외 제외 후 실제 대면 전환 가능 인원 기반으로 목표 설정",
    dueStart:"2026-06-25", dueEnd:"2026-06-25" },

  /* g5 — 장기 줌예배자 심방 (관통) */
  { id:"t21", goal:"g5", scope:"region", type:"once", roles:["구역장","팀장"],
    title:"장기 줌예배자 본격 심방 착수",
    note:"첫 접촉 결과 기반 — 예외 제외 후 실제 대면화 타겟",
    dueStart:"2026-06-22", dueEnd:"2026-06-30" },

  /* g6 — 상시 운영 (7/1~) */
  { id:"t22", goal:"g6", scope:"shared", type:"weekly", roles:["서기"],
    title:"주간 출석 집계 가동 — 지역별 현황",
    note:"매주 엑셀 받기 → 통합 집계 → 지역별 현황판 갱신",
    dueStart:"2026-07-01", dueEnd:"2026-07-27" },
  { id:"t23", goal:"g6", scope:"shared", type:"weekly", roles:["서기","과장"],
    title:"결석 카운트 추적",
    note:"결석 시작 → 1·2개월 집중 심방 → 3개월 연속 결석 시 사고처리 대상 지정 → 2개월 유예 → 그래도 결석이면 사고처리(명단 제외). 결석부터 실제 사고처리까지 총 5개월",
    dueStart:"2026-07-01", dueEnd:"2026-07-27" },
  { id:"t24", goal:"g6", scope:"region", type:"weekly", roles:["구역장","팀장"],
    title:"장기 줌예배자 심방 지속",
    note:"관계 회복 → 초대 → 확정, 점진적 진행",
    dueStart:"2026-07-01", dueEnd:"2026-07-27" },

  /* g7 — 7/26 집중·마무리 (7/19~27) */
  { id:"t25", goal:"g7", scope:"region", type:"once", roles:["구역장","팀장"],
    title:"7/26 집중 심방",
    note:"6/21 불참자 + 장기 줌예배자 대상 집중 재접촉",
    dueStart:"2026-07-19", dueEnd:"2026-07-25" },
  { id:"t26", goal:"g7", scope:"region", type:"once", roles:["팀장"],
    title:"7/26 당일 참석 여부 기록",
    note:"6/21 대비 전환율 비교 분석 자료 기반",
    dueStart:"2026-07-26", dueEnd:"2026-07-26" },
  { id:"t27", goal:"g7", scope:"shared", type:"once", roles:["과장","서기"],
    title:"결과 분석 + 다음 단계 계획",
    note:"잔여 미출석자 = 6/21·7/26 두 번 다 심방했는데도 끝내 대면에 안 나온 장기 줌예배자. 이들의 결석 카운트가 언제 사고처리 시점(3개월+유예 2개월)에 닿는지 정리 → 다음 3개월 전략 수정",
    dueStart:"2026-07-27", dueEnd:"2026-07-27" },

  /* 장기 과제 (병행) — goal 없음, 별도 섹션 */
  { id:"t28", goal:"long", scope:"shared", type:"once", roles:["과장","서기"],
    title:"지역별 출석 취합 방식 통일",
    note:"엑셀·문자 혼재 → 표준 양식 또는 자동화로 통일",
    dueStart:"2026-06-13", dueEnd:"2026-07-27" },
  { id:"t29", goal:"long", scope:"shared", type:"once", roles:["과장","서기"],
    title:"출석 앱 데이터 활용 개선",
    note:"이름 마스킹·API 한계 우회 방안 수립",
    dueStart:"2026-06-13", dueEnd:"2026-07-27" },
  { id:"t30", goal:"long", scope:"shared", type:"once", roles:["과장","서기"],
    title:"새신자부 체계 보완",
    note:"새신자 지역에 등록 1년 넘은 성도 35~40명이 일반 지역으로 단계 향상(편입)되지 못한 채 방치 → 소속감 없어 이탈하는 구조. 단계 향상을 자동으로 추적·관리하는 틀 만들기",
    dueStart:"2026-06-13", dueEnd:"2026-07-27" },
];

/* 사고처리 관리 — 1차 안내판 단계 정의 (나중에 명단 데이터 연동) */
const DELINQUENCY = {
  intro: "결석 시작부터 실제 사고처리(명단 제외)까지 총 5개월. 3개월 차기 전에 잡는 것이 핵심입니다.",
  stages: [
    { month:"1개월 결석",        action:"안내 연락 — 가볍게 안부",         tone:"#2F6B5E" },
    { month:"2개월 결석",        action:"집중 심방 — 관계 회복 시작",       tone:"#B98821" },
    { month:"3개월 연속 결석",   action:"사고처리 대상 지정 — 마지막 집중", tone:"#C8553D" },
    { month:"유예 2개월",        action:"회복 마지막 기회 — 끝까지 접촉",   tone:"#C8553D" },
    { month:"그래도 결석",       action:"사고처리(명단 제외)",             tone:"#76746E" },
  ],
};

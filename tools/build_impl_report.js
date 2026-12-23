// 실제 구현 보고서(.docx) 생성 스크립트 (P20) — 「시스템 구축 보고서」 후속
// v1.2: 코드 부록 삭제, 결과를 문장 중심으로 설명 (P15)
// 실행: node tools/build_report.js  →  방울토마토_스마트팜_시스템구축보고서.docx
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun,
  AlignmentType, HeadingLevel, LevelFormat, WidthType, ShadingType, BorderStyle,
  PageBreak, TableOfContents, Header, Footer, PageNumber, PageOrientation,
} = require("docx");

const ROOT = path.resolve(__dirname, "..");
const rd = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const FONT = "맑은 고딕";
const MONO = "Consolas";
const W = 9638; // A4 본문 폭(DXA), 좌우 여백 2cm
const C_MAIN = "1F5C3A", C_ACC = "C0392B", C_HEAD = "E3EFE6", C_CODE = "F4F6F5";

// ---------- 기본 블록 ----------
const run = (t, o = {}) => new TextRun({ text: t, font: FONT, ...o });
function rich(text, o = {}) {
  // **굵게** 와 `코드` 표기를 해석
  const parts = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(run(text.slice(last, m.index), o));
    const s = m[0];
    if (s.startsWith("**")) parts.push(run(s.slice(2, -2), { ...o, bold: true }));
    else parts.push(run(s.slice(1, -1), { ...o, color: "2E5E45" }));
    last = m.index + s.length;
  }
  if (last < text.length) parts.push(run(text.slice(last), o));
  return parts;
}
const P = (text, o = {}) => new Paragraph({ children: rich(text, o.run || {}), spacing: { after: 120, line: 300 }, alignment: o.align, ...o.para });
const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(t)], pageBreakBefore: true });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [run(t)] });
const H3 = (t, pb = false) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [run(t)], pageBreakBefore: pb });
const B = (t, lvl = 0) => new Paragraph({ numbering: { reference: "bul", level: lvl }, children: rich(t), spacing: { after: 60, line: 290 } });
const N = (t, ref = "num") => new Paragraph({ numbering: { reference: ref, level: 0 }, children: rich(t), spacing: { after: 60, line: 290 } });
const brk = () => new Paragraph({ children: [new PageBreak()] });

const border = { style: BorderStyle.SINGLE, size: 4, color: "B7C4BC" };
const borders = { top: border, bottom: border, left: border, right: border };
function cell(text, width, o = {}) {
  const lines = String(text).split("\n");
  return new TableCell({
    width: { size: width, type: WidthType.DXA }, borders,
    shading: o.fill ? { fill: o.fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    columnSpan: o.span,
    children: lines.map((l) => new Paragraph({
      alignment: o.align, spacing: { after: 0, line: 260 },
      children: o.mono ? [new TextRun({ text: l, font: MONO, size: 17 })] : rich(l, { size: o.size || 18, bold: o.bold, color: o.color }),
    })),
  });
}
function table(headers, rows, ratios, o = {}) {
  const tot = ratios.reduce((a, b) => a + b, 0);
  const ws = ratios.map((r) => Math.floor((W * r) / tot));
  ws[ws.length - 1] += W - ws.reduce((a, b) => a + b, 0);
  const hdr = new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, ws[i], { fill: C_HEAD, bold: true, align: AlignmentType.CENTER })) });
  const body = rows.map((r, ri) => new TableRow({ children: r.map((c, i) => cell(c, ws[i], { fill: o.zebra && ri % 2 ? "F8FAF9" : undefined, mono: o.monoCols && o.monoCols.includes(i), align: o.center && o.center.includes(i) ? AlignmentType.CENTER : undefined })) }));
  return [new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: ws, rows: [hdr, ...body] }), new Paragraph({ spacing: { after: 120 }, children: [] })];
}
const caption = (t) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 200 }, children: [run(t, { size: 18, italics: true, color: "555555" })] });
function img(rel, widthPx, cap, maxH = 99999) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  let width = widthPx, height = Math.round((h / w) * widthPx);
  if (height > maxH) { height = maxH; width = Math.round((w / h) * maxH); }
  return [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120 }, children: [new ImageRun({ type: "png", data: buf, transformation: { width, height }, altText: { title: cap, description: cap, name: path.basename(rel) } })] }), caption(cap)];
}
// 코드/프롬프트 상자: 회색 배경 1칸 표
function codeBox(text, o = {}) {
  const lines = text.replace(/\s+$/, "").split("\n");
  return [new Table({
    width: { size: W, type: WidthType.DXA }, columnWidths: [W],
    rows: [new TableRow({ children: [new TableCell({
      width: { size: W, type: WidthType.DXA }, shading: { fill: o.fill || C_CODE, type: ShadingType.CLEAR, color: "auto" },
      borders: { top: border, bottom: border, right: border, left: { style: BorderStyle.SINGLE, size: 18, color: o.bar || C_MAIN } },
      margins: { top: 80, bottom: 80, left: 160, right: 120 },
      children: lines.map((l) => new Paragraph({ spacing: { after: 0, line: o.prompt ? 270 : 230 }, children: [new TextRun({ text: l.length ? l : " ", font: o.prompt ? FONT : MONO, size: o.size || (o.prompt ? 18 : 15) })] })),
    })] })],
  }), new Paragraph({ spacing: { after: 120 }, children: [] })];
}
const label = (t, color = C_MAIN) => new Paragraph({ spacing: { before: 120, after: 60 }, children: [run(t, { bold: true, color, size: 19 })] });
const callout = (title, lines, fill = "FFF6E5", bar = "E0A030") => {
  const rows = [new Paragraph({ spacing: { after: 60 }, children: [run(title, { bold: true, size: 19 })] }), ...lines.map((l) => new Paragraph({ spacing: { after: 40, line: 270 }, children: rich(l, { size: 18 }) }))];
  return [new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [W], rows: [new TableRow({ children: [new TableCell({ width: { size: W, type: WidthType.DXA }, shading: { fill, type: ShadingType.CLEAR, color: "auto" }, borders: { top: border, bottom: border, right: border, left: { style: BorderStyle.SINGLE, size: 18, color: bar } }, margins: { top: 100, bottom: 100, left: 160, right: 120 }, children: rows })] })] }), new Paragraph({ spacing: { after: 120 }, children: [] })];
};

// ---------- 번호 목록: 목록마다 번호를 1부터 다시 시작 ----------
let listInstance = 0;
const newList = () => ++listInstance;
const NL = (t, inst) => new Paragraph({ numbering: { reference: "num", level: 0, instance: inst }, children: rich(t), spacing: { after: 60, line: 290 } });
const CH = (t) => H1(t);                       // 장 제목 (제N장)
const prompt = (text) => codeBox(text, { prompt: true, fill: "F1F7F3" });

const ch = [];
const S = (x) => ch.push(x);
const SP = (...xs) => xs.forEach((x) => (Array.isArray(x) ? ch.push(...x) : ch.push(x)));

// ================= 표지 =================
S(new Paragraph({ spacing: { before: 2200 }, alignment: AlignmentType.CENTER, children: [run("SYSTEM IMPLEMENTATION REPORT", { size: 22, color: "6B8F78", bold: true, characterSpacing: 40 })] }));
S(new Paragraph({ spacing: { before: 300, after: 200 }, alignment: AlignmentType.CENTER, children: [run("방울토마토 스마트팜", { size: 56, bold: true, color: C_MAIN })] }));
S(new Paragraph({ alignment: AlignmentType.CENTER, children: [run("실제 구현 보고서", { size: 48, bold: true })] }));
S(new Paragraph({ spacing: { before: 300 }, alignment: AlignmentType.CENTER, border: { top: { style: BorderStyle.SINGLE, size: 8, color: C_MAIN, space: 12 } }, children: [run("「시스템 구축 보고서」 후속 — 실제 장비용 코드와 운영 체계", { size: 24, color: "444444" })] }));
S(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 1400 }, children: [run("(중간 과제 진행 보고서 — 프롬프트 스크립트 포함)", { size: 20, color: "777777" })] }));
const coverRows = [["과목명", ""], ["담당 교수", ""], ["학과 / 학번", ""], ["성명", ""], ["제출일", "2026년 12월 24일"], ["문서 버전", "v3.0 (Git 태그 v3.0)"]];
S(new Table({ width: { size: 6000, type: WidthType.DXA }, columnWidths: [1800, 4200], alignment: AlignmentType.CENTER,
  rows: coverRows.map(([a, b]) => new TableRow({ children: [cell(a, 1800, { fill: C_HEAD, bold: true, align: AlignmentType.CENTER, size: 20 }), cell(b, 4200, { size: 20 })] })) }));
S(brk());

// ================= 문서 정보 + 목차 =================
S(new Paragraph({ spacing: { after: 120 }, children: [run("문서 개정 이력", { bold: true, size: 26, color: C_MAIN })] }));
SP(table(["버전", "내용", "보고서"], [
  ["v1.3", "가상 온실(시뮬레이션) 기반 스마트팜 완성, DB 설계, 시퀀스 다이어그램", "「시스템 구축 보고서」"],
  ["v2.0", "관리자 사이트, 관제 화면, GA4 연동, 실시간 실행기", "이 보고서 제1장"],
  ["v3.0", "실제 장비용 코드: 장치 계층, 안전장치, 제어 서비스, 시험 27개 추가", "이 보고서 제3장~제11장"],
], [1.1, 6.2, 2.7], { center: [0] }));
S(new Paragraph({ spacing: { before: 200, after: 120 }, children: [run("목차", { bold: true, size: 26, color: C_MAIN })] }));
S(new TableOfContents("목차", { hyperlink: true, headingStyleRange: "1-2" }));
S(P("※ Word에서 목차가 비어 보이면 목차 위에서 마우스 오른쪽 → '필드 업데이트'를 누른다.", { run: { size: 16, color: "888888" } }));

// ================= 들어가며 =================
S(H1("들어가며"));
S(P("이 보고서는 앞서 제출한 「시스템 구축 보고서」(v1.3)의 후속이다. 앞 보고서에서는 손으로 하던 방울토마토 농사 6단계를 시스템으로 바꾸는 방법을 제안하고, 컴퓨터 속 가상 온실에서 120일 동안 재배해 시스템이 동작함을 확인했다. 그 결과 발아율 91.4%, 수확 685개를 얻었고, 빛이 부족할 때만 LED를 켜도록 개선해 LED 사용 시간을 약 26% 줄였다."));
S(P("다만 앞 보고서의 시스템은 실제 장비 없이 동작하는 시제품이었다. 이 보고서는 그 다음 단계로, **이 스마트팜을 실제 온실에 설치한다면 코드를 어떻게 짜야 하는가**를 다룬다. 실제로 코드를 작성했고, 장비 없이 실행할 수 있는 방법으로 시험까지 마쳤다."));
SP(callout("이 보고서의 핵심", [
  "**무엇을 했나**: 앞 보고서의 판단 코드는 한 줄도 고치지 않고, 그 아래에 실제 장비와 대화하는 '장치 계층', 장비를 보호하는 '안전장치', 24시간 도는 '제어 서비스'를 새로 만들었다 (새 파일 17개, 1,556줄).",
  "**어떻게 확인했나**: 장비 대신 가짜 장치와 가상 시계를 끼워 실제 코드를 그대로 돌렸다. 자동 시험 50개(기존 23개 + 새 27개)가 모두 통과했다.",
  "**무엇을 찾았나**: 시험 중에 실제 온실이었다면 사고로 이어졌을 문제 4개를 찾아 고쳤다. 예를 들어 덜 익은 주황 열매를 '완숙'으로 판정하는 문제가 있었다.",
  "**무엇이 남았나**: 실제 센서와 릴레이에 연결해 돌려 본 적은 아직 없다. 현장 시운전이 다음 단계이다.",
], "EEF6F0", C_MAIN));
S(H2("앞 보고서와 이 보고서의 관계"));
SP(table(["구분", "「시스템 구축 보고서」(v1.3)", "이 보고서 (v3.0)"], [
  ["다루는 것", "무엇을, 왜 만드는가 (제안·계획·설계·시뮬레이션 결과)", "실제 장비에서 어떻게 돌아가게 하는가 (코드·안전·설치)"],
  ["센서와 장치", "가상 온실이 값을 계산", "RS-485 센서, GPIO 릴레이, 카메라, 벌통 계수기"],
  ["판단 코드", "controllers/ 작성", "그대로 사용 (변경 없음)"],
  ["시험", "자동 시험 23개", "자동 시험 50개 (실제 통신 시험 포함)"],
  ["발견한 문제", "문제 #1~#5 (그중 #2, #3, #5는 미해결)", "#2와 #5를 실제 장비 코드에서 해결, 새 문제 4개 발견·해결"],
], [1.6, 4.2, 4.2]));
S(H2("먼저 알아 두면 좋은 용어"));
SP(table(["용어", "쉬운 설명"], [
  ["RS-485 / Modbus", "RS-485는 센서 여러 개를 긴 선 하나로 잇는 통신 방식이고, Modbus는 그 선 위에서 '몇 번 장치의 몇 번 칸 값을 달라'고 주고받는 약속이다"],
  ["라즈베리파이 / GPIO", "손바닥만 한 컴퓨터이다. GPIO는 이 컴퓨터가 전기 신호를 내보내거나 받는 핀이다"],
  ["릴레이 / 접촉기", "작은 신호로 큰 전기를 붙였다 떼는 스위치이다. 난방기처럼 전류가 큰 장치는 릴레이가 접촉기를 거쳐 켠다"],
  ["펄스", "장치를 계속 켜 두지 않고 정해진 몇 초만 켰다가 끄는 방식이다"],
  ["인터록(동시 동작 금지)", "난방기와 냉방기처럼 함께 켜지면 안 되는 장치가 동시에 켜지지 못하게 막는 것이다"],
  ["채터링", "장치가 기준값 근처에서 짧은 간격으로 계속 켜졌다 꺼졌다 하는 현상이다. 모터와 접점이 빨리 닳는다"],
  ["systemd", "리눅스에서 프로그램을 켜 두고, 멈추면 다시 켜 주는 관리자이다"],
  ["가짜 장치(mock) / dry-run", "실제 장비 대신 같은 방식으로 동작하는 가짜를 끼워 프로그램을 시험하는 방법이다"],
], [2.6, 7.4]));

// ================= 제1장 =================
S(CH("제1장 앞 보고서 이후의 작업 경과"));
S(P("앞 보고서를 완성한 뒤 다섯 가지 작업을 더 했다. 발표 준비, 운영 이관 문서, 웹 시스템(v2.0), 그리고 이 보고서의 중심인 실제 구현(v3.0)이다. 모든 작업은 앞 보고서와 같은 방식으로 생성형 AI(Claude)에게 단계별로 지시하고 결과를 직접 확인하며 진행했다."));
SP(table(["순서", "작업", "결과물", "저장 위치"], [
  ["1", "소스 코드를 GitHub에 올리고 산출물 공유", "GitHub 저장소, 보고서 첨부 Release(v1.3)", "github.com/ihyewon0111/cherry-tomato-smartfarm"],
  ["2", "발표자료 제작", "PowerPoint 10장 (슬라이드 노트에 대본)", "저장소 (P17)"],
  ["3", "발표 대본 작성과 축약", "약 6분 분량 대본 (넘김 시점 표시, 예상 질문 3개)", "Claude 문서"],
  ["4", "운영팀 이관 문서", "운영 이관 보고서 (설치 보고서 + 운영 매뉴얼 + 소프트웨어 아키텍처)", "Claude 문서"],
  ["5", "관리자 사이트·관제 화면·GA4 (v2.0)", "Django 웹, 실시간 실행기, 웹 시험 13개", "저장소 압축본 (P18)"],
  ["6", "실제 장비용 코드 (v3.0)", "장치 계층, 안전장치, 제어 서비스, 시험 27개", "저장소 hardware-v3 브랜치 (P19)"],
], [0.8, 3, 4, 2.2], { center: [0], zebra: true }));
S(H2("웹 시스템(v2.0) 요약"));
S(P("실제 구현에 앞서, 운영자가 시스템을 쓰는 창구인 웹을 만들었다. 실제 장비 코드(v3.0)는 이 웹과 같은 DB를 쓰도록 설계했으므로 여기서 간단히 정리한다."));
SP(table(["구성", "하는 일", "사용 기술"], [
  ["관리자 사이트", "생육 단계 목표값 수정(다음 제어부터 반영), 경보 확인 처리, 모든 기록 조회. 기록 표는 보기만 가능하다", "Django Admin"],
  ["관제 화면", "현재 센서 값과 목표 비교, 장치 12종 상태, 6·24·72시간 추이 그래프, 경보, 최근 7일 요약. 5초마다 갱신한다", "Django + Chart.js"],
  ["GA4", "화면 방문과 그래프 기간 변경·경보 확인·관리자 이동을 수집한다", "gtag.js"],
  ["실시간 실행기", "10분짜리 제어를 몇 초마다 실행해 화면이 실시간으로 움직이게 한다", "Python"],
], [2, 5.6, 2.4]));
SP(img("docs/figures/web_dashboard.png", 400, "그림 1. 관제 화면 (가상 재배 100일째)"));

// ================= 제2장 =================
S(CH("제2장 작업 과정과 프롬프트 스크립트"));
S(P("앞 보고서와 마찬가지로, 결과물보다 결과물을 만든 과정을 먼저 보인다. 아래는 앞 보고서 이후 생성형 AI에 실제로 입력한 요청 원문이다. 요청마다 그 의도와 결과, 그리고 직접 확인하고 고친 점을 적었다."));
S(H2("AI와 일한 원칙"));
S(P("앞 보고서에서 정한 원칙을 그대로 지켰다. 한 번에 한 가지만 지시하고, 만든 기능에는 자동 시험을 함께 요구하며, 결과를 직접 읽고 이상한 점이 있으면 다시 지시했다. 이번에 새로 더한 원칙은 다음 두 가지이다."));
S(B("**장비를 사기 전에 가짜 장치로 먼저 돌린다.** 실제 온실에서는 실수 하나가 장비 고장이나 작물 피해로 이어진다. 그래서 같은 코드를 가짜 장치로 먼저 돌려 문제를 찾았다."));
S(B("**판단 코드는 건드리지 않는다.** 앞 보고서에서 검증한 판단 코드를 그대로 두어야, 실제 구현 단계에서 생긴 문제가 어디서 왔는지 분명해진다."));
const steps = [
  ["GitHub 업로드와 산출물 공유", "프로그램 소스 코드를 GitHub에 넣어서 소스코드 올린다음에 산출물들 공유하고싶어. 어떻게 하는지 자세하게 알려줘",
    ["Git 기록(커밋 16개)과 버전 태그를 그대로 올리는 방법을 안내받아 직접 실행했다. 웹에서 파일을 끌어다 놓으면 작업 기록이 사라진다는 점을 알게 되었다.",
     "보고서는 GitHub Release에 첨부했고, 제출 시스템이 문서 파일만 받으므로 보고서 안에 저장소 주소를 적는 방식으로 정리했다."]],
  ["P17. 발표자료", "그럼 이제 이 내용들을 담은 파워포인트 발표자료(ppt)도 만들어줘. 너가 중요하다고 생각하는 핵심 내용들만 담아서 길게는 말고 간단하게",
    ["핵심 결과 → 손농사 6단계 → 구성 → 개발 과정 → 설계 그림 → 결과 → 문제 해결 → 배운 점 순서의 10장으로 만들었다. 슬라이드마다 노트에 발표 대본을 넣었다."]],
  ["발표 대본", "너가 ppt 만들어준거 있잖아 그거 대본 보면서 발표할수있게 대본 작성해줘. 근데 좀 듣는사람도 이해하기쉽게 핵심내용 중심으로 그리고 ppt 넘기는 타이밍까지 적어줘 대본에\n\n(이어서) 분량 좀 적게 줄여봐",
    ["처음에는 약 10분 분량으로 썼고, 슬라이드마다 넘기는 시점과 화면을 가리키는 동작을 표시했다.",
     "분량을 줄여 달라는 요청에 따라 슬라이드마다 2~3문장, 약 6분 분량으로 다시 썼다."]],
  ["운영 이관 보고서", "* 운영팀에 이관을 위해 필요한 것\n   * 운영 매뉴얼\n   * 설치 보고서\n   * bortis nisl ut aliquip ex ea commodo consequat 내 토마토 스마트팜의 내용을 바탕으로 이것들을 모두 포함하 보고서를 작성해주고 나의 스마트팜의 소프트웨어 아키텍처를 그려줘. 그리고 내가 이해하기 쉽도록 전체적인 내용에 대해 따로 설명도 해줘",
    ["세 번째 항목의 영문은 양식에 들어 있던 임시 글자(lorem ipsum)로 판단해 제외했다.",
     "깨끗한 환경에 실제로 새로 설치해 시험 23개 통과와 결과 일치를 확인한 뒤 설치 보고서를 썼다. 이 과정에서 '같은 DB 이름으로 다시 실행하면 기존 기록이 지워진다'는 운영상 위험을 찾아 매뉴얼에 백업 절차를 넣었다."]],
  ["P18. 웹 시스템 (v2.0)", "그럼 이거 이제 바이브코딩으로 시스템을 운영하면서 admin site(관리자용 사이트), GA4, 스마트팜의 관제 소프트를 만들어줘. 어떤 프레임워크를 사용할지도 알려줘",
    ["관리자 사이트가 기본으로 들어 있는 Django를 골랐다. 제어 루프를 10분 단위로 쪼갠 뒤, 120일 결과가 이전과 완전히 같은지 CSV까지 비교해 기존 기능이 망가지지 않았음을 확인했다.",
     "화면을 직접 캡처해 보다가 온도 그래프의 목표선이 밤 목표 하나로만 그려지는 문제를 찾아 낮/밤 목표 띠로 고쳤다."]],
  ["P19. 실제 장비용 코드 (v3.0)", "이제 이 스마트 팜을 실제로 코드로 구현해서 만든다면 어떻게 코드를 짜면 되고 코드들에 대한 보고서를 작성해줘",
    ["판단 코드는 그대로 두고 장치 계층·안전장치·제어 서비스를 새로 만들었다. 가짜 장치로 3일을 돌리고 시험 27개를 작성하는 과정에서 문제 4개를 찾아 고쳤다 (제9장).",
     "아직 GitHub에 올리지 않은 v2.0과 충돌하지 않도록, 기존 파일은 고치지 않고 새 파일만 추가하는 방식을 택했다."]],
  ["P20. 이 보고서", "실제 보고서를 만들어줘. 전에 완성했던 보고서의 내용과 이어지게끔. ~이다. 한다. 체로. 그리고 몇절 몇절 이렇게 하면 헷갈리니 정확히 정리해서 다른 표현 써줘",
    ["형식은 앞 보고서와 같은 Word 파일로, 앞 보고서를 이어받는 별도 보고서로 정했다.",
     "문체를 '~이다/한다'로 통일하고, 'O.O절' 같은 번호 참조 대신 장 제목으로 가리키도록 했다. 소제목에도 번호를 붙이지 않았다."]],
];
for (const [title, text, notes] of steps) {
  S(H3(title));
  SP(prompt(text));
  for (const n of notes) S(B(n));
}

// ================= 제3장 =================
S(CH("제3장 실제 구현의 방향"));
S(P("실제 온실에서 돌아가게 하려면 **판단 코드는 그대로 두고, 그 아래에 장치와 대화하는 코드와 안전장치를 새로 붙이면 된다.** 앞 보고서의 설계 단계에서 '센서 부분만 바꾸면 실제 장비에 쓸 수 있게' 층을 나누어 두었기 때문에 가능한 방식이다."));
S(H2("바뀌는 것과 그대로인 것"));
SP(table(["구분", "시뮬레이션 (v1~v2)", "실제 장비 (v3.0)"], [
  ["센서 값", "가상 온실이 계산", "RS-485 Modbus 센서 6종에서 읽음"],
  ["장치 켜기/끄기", "가상 온실의 숫자에 반영", "라즈베리파이 GPIO → 릴레이 → 실제 장치"],
  ["열매 판정", "만들어 낸 색 목록", "카메라 사진에서 열매를 찾아 색으로 판정"],
  ["벌 방문 수", "난수", "벌통 입구 적외선 계수기"],
  ["시간", "120일을 몇 초 만에 계산", "벽시계 기준 10분마다 (:00, :10, :20 …)"],
  ["안전장치", "없음 (잘못 켜도 숫자만 틀림)", "동시 동작 금지, 최소 유지 시간, 펄스·하루 한도, 센서 고장 대응, 비상 정지"],
  ["실행", "명령 한 번 실행", "systemd 서비스로 24시간, 멈추면 자동 재시작"],
  ["판단 코드", "controllers/", "그대로 사용"],
], [1.8, 3.8, 4.4]));
S(H2("설계 원칙"));
S(B("**장비가 달라도 같은 모양으로 주고받는다.** 센서는 언제나 온도·습도·CO₂·빛·EC·pH 여섯 값을, 릴레이는 '장치 이름: 켬/끔'을 주고받는다. 그래서 제어 서비스는 진짜 장치와 가짜 장치를 구분하지 않는다."));
S(B("**현장마다 다른 값은 설정 파일에 둔다.** 센서 주소, 릴레이 핀 번호, 안전 한도는 장비를 살 때마다 달라지므로 코드가 아닌 설정 파일 하나에 모았다."));
S(B("**판단과 실행 사이에 안전장치를 둔다.** 판단 코드가 무엇을 요청하든, 장치에 닿기 전에 반드시 안전장치를 거친다."));
S(B("**멈출 때는 언제나 모두 끈다.** 종료 신호를 받거나 예상하지 못한 오류가 나면 모든 장치를 끈다."));

// ================= 제4장 =================
S(CH("제4장 시스템 구성"));
S(P("아래 그림은 실제 장비 버전의 전체 구조이다. 센서 값은 아래에서 위로 올라가 판단 코드에 들어가고, 판단 결과는 안전장치를 통과한 것만 릴레이로 내려가 장치를 움직인다. 점선으로 그린 맨 아래 줄이 온실에 설치되는 실제 장비이다."));
SP(img("docs/figures/hw_architecture.png", 600, "그림 2. 실제 장비 버전의 시스템 구성"));
S(P("오른쪽의 DB는 관제·관리자 웹(v2.0)과 함께 쓴다. 관리자 사이트에서 목표값을 고치면 제어 서비스가 다음 10분 주기에 그 값을 읽어 쓴다. 설정 파일(farm.toml)에는 센서 주소, 핀 번호, 안전 한도가 들어 있다."));
S(H2("필요한 장비"));
SP(table(["구분", "장비", "연결되는 코드"], [
  ["제어 컴퓨터", "라즈베리파이 4 또는 5", "제어 서비스 전체"],
  ["센서 연결", "USB-RS485 변환기 (또는 RS485-이더넷 게이트웨이)", "Modbus 센서 드라이버"],
  ["센서", "Modbus 출력 온습도·CO₂·광량자(PAR)·EC·pH 센서", "설정 파일의 센서 항목"],
  ["장치 연결", "광절연 릴레이 모듈 16채널", "GPIO 릴레이 드라이버"],
  ["큰 전력 장치", "난방기·냉방기용 전자접촉기 또는 SSR (릴레이 모듈이 직접 감당하지 못하는 전류)", "릴레이가 접촉기를 켠다"],
  ["카메라", "라즈베리파이 카메라 모듈 또는 USB 카메라", "카메라 열매 판정"],
  ["벌통", "적외선 빔 센서", "벌통 계수기"],
  ["안전", "비상 정지 버튼, 과열 차단 온도조절기, 퓨즈·차단기", "배선 (제7장)"],
], [1.8, 5.4, 2.8]));

// ================= 제5장 =================
S(CH("제5장 코드 구조"));
S(P("새 코드는 세 층으로 나뉜다. 장치 계층은 장비와 값을 주고받고, 안전장치는 판단 결과를 장치로 보내기 전에 거르며, 제어 서비스는 이 모두를 10분마다 순서대로 부른다. 기존 파일은 하나도 고치지 않았고 새 파일만 추가했다."));
SP(table(["파일", "줄 수", "하는 일"], [
  ["smartfarm/hw/base.py", "58", "센서·릴레이·카메라·벌통 계수기가 지켜야 할 약속(인터페이스)"],
  ["smartfarm/hw/modbus_sensors.py", "105", "RS-485 Modbus 센서 6종 읽기. 재시도하고, 끝내 실패하면 '값 없음(NaN)'"],
  ["smartfarm/hw/relay.py", "41", "GPIO 핀으로 릴레이 13칸 켜고 끄기"],
  ["smartfarm/hw/camera.py", "101", "사진에서 열매를 찾고 색상(Hue)으로 익은 정도 판정"],
  ["smartfarm/hw/hive.py", "29", "벌통 입구 적외선 센서로 출입 횟수 세기"],
  ["smartfarm/hw/mock.py", "73", "장비 없이 돌리는 가짜 장치 (시험·시연)"],
  ["smartfarm/safety.py", "109", "동시 동작 금지, 최소 유지 시간, 펄스·하루 한도, 센서 고장 대응, 비상 정지"],
  ["smartfarm/service.py", "413", "10분 주기 제어, 하루 작업, DB 연결, systemd 감시, 실행 명령"],
  ["config/farm.example.toml", "139", "현장 설정: 센서 주소, 핀 번호, 안전 한도"],
  ["deploy/smartfarm.service", "24", "라즈베리파이 자동 실행 설정"],
  ["tests/ (새 파일 3개)", "379", "장치·안전장치·서비스 시험 27개"],
], [3.6, 0.9, 5.5], { monoCols: [0], center: [1], zebra: true }));
S(P("**설정을 코드와 나눈 이유**: 센서 주소, 레지스터 번호, 릴레이 핀 번호는 현장마다, 장비를 살 때마다 달라진다. 이 값을 코드에 쓰면 장비를 바꿀 때마다 코드를 고쳐야 한다. 그래서 모두 `config/farm.toml` 한 파일에 모았고, 현장에서는 이 파일만 고친다."));

// ================= 제6장 =================
S(CH("제6장 장치 계층"));
S(P("장치 계층의 원칙은 하나이다. **장비가 무엇이든 제어 서비스에는 같은 모양으로 값을 넘긴다.** 센서는 언제나 여섯 값 묶음을, 릴레이는 '장치 이름: 켬/끔'을, 카메라는 앞 보고서의 수확 모듈이 쓰던 열매 목록을 주고받는다."));
S(H2("센서 — RS-485 Modbus"));
S(P("온실용 센서는 대부분 RS-485 선으로 Modbus 방식에 따라 값을 보낸다. 라즈베리파이는 USB-RS485 변환기로 연결하고, 센서마다 장치 번호와 레지스터 주소를 물어 값을 받는다. 받은 값은 정수(예: 253)이므로 배율(0.1)을 곱해 25.3℃로 바꾼다."));
SP(codeBox(
`@dataclass(frozen=True)
class SensorSpec:
    name: str          # temp / humidity / co2 / par / ec / ph
    device_id: int     # Modbus 장치 번호
    register: int      # 값이 들어 있는 레지스터 주소
    scale: float = 1.0 # 253 × 0.1 = 25.3℃
    signed: bool = False`));
S(B("**실패해도 멈추지 않는다.** 센서 하나가 응답하지 않으면 두 번 더 시도하고, 그래도 안 되면 그 값만 '값 없음'으로 두고 나머지 다섯은 정상으로 읽는다. '값 없음'은 앞 보고서의 측정 범위 검사에서 걸러져 '센서 이상' 경보로 이어진다."));
S(B("**영하 온도를 처리한다.** 영하 온도는 16비트 정수의 위쪽 절반으로 온다. 부호 있는 값으로 설정하면 65436을 -100으로 바꿔 -10.0℃가 된다."));
S(B("**pymodbus 버전 차이를 감싼다.** 통신 라이브러리 pymodbus는 3.10부터 인자 이름이 `slave`에서 `device_id`로 바뀌었다. 두 이름을 모두 처리해 라즈베리파이에 깔린 버전이 달라도 동작한다."));
S(B("**센서 주소는 예시 값이다.** 설정 파일의 장치 번호·레지스터·배율은 예시이며, 실제로는 구매한 센서의 데이터시트를 보고 적어야 한다."));
S(H2("장치 — GPIO 릴레이"));
S(P("라즈베리파이 핀 하나가 릴레이 한 칸을 켜고 끄고, 릴레이가 난방기·펌프·밸브·LED의 전원을 붙였다 뗀다. 장치 13종(앞 보고서의 12종과 진동수분기)에 핀을 하나씩 배정한다."));
S(B("흔히 파는 릴레이 모듈은 신호가 LOW일 때 켜지므로, 설정의 기본값을 그렇게 두었다."));
S(B("릴레이는 평소 열린 접점(NO)에 연결한다. 그래야 전원이 나가거나 프로그램이 죽었을 때 장치가 저절로 꺼진다."));
S(B("실수로 두 장치에 같은 핀을 배정하면 시작할 때 바로 오류를 낸다. 프로그램이 끝날 때는 언제나 모든 장치를 끈다."));
S(H2("카메라 — 열매 찾기와 익은 정도"));
S(P("OpenCV로 사진을 색상 공간(HSV)으로 바꾼 뒤, 빨강~노랑 계열 덩어리를 열매로 찾는다. 덩어리 안의 점마다 진짜 빨강인지 판정해 앞 보고서의 수확 규칙(빨간 비율 80% 이상이면 수확)에 넘긴다. 사진 아래쪽에 있는 열매일수록 먼저 달린 송이로 본다."));
S(P("시험 중에 중요한 문제를 찾았다. 시뮬레이션에서 쓰던 규칙(빨강 값이 초록 값의 1.4배 이상)은 **주황색도 빨강으로 센다.** 실제 사진이었다면 덜 익은 주황 열매까지 수확 지시가 나갔을 것이다. 그래서 카메라 코드는 색상 값(Hue 10 이하 또는 170 이상)으로 빨강을 판정하게 했다. 색상 값은 조명 밝기가 바뀌어도 덜 흔들린다. 시뮬레이션 결과가 바뀌지 않도록 앞 보고서의 규칙 자체는 그대로 두었다."));
S(P("초록 열매는 잎과 색이 같아 찾지 못한다. 수확 대상이 아니므로 수확 지시에는 영향이 없지만, 열매 수를 정확히 세려면 학습된 객체 검출 모델(YOLO 등)이 필요하다. 그때는 열매를 찾는 함수 하나만 바꾸면 된다."));
S(H2("벌통 계수기"));
S(P("벌통 입구의 적외선 센서가 벌이 지나갈 때마다 신호를 준다. 하루 출입 횟수에 '한 번 나가서 들르는 꽃 수'를 곱하고 핀 꽃 수로 나누어 '꽃 하나당 방문 수'를 추정하고, 이를 앞 보고서의 꽃가루받이 판단에 넘긴다. '한 번에 들르는 꽃 수'는 현장에서 몇 번 직접 세어 보정해야 하는 값이다."));

// ================= 제7장 =================
S(CH("제7장 안전장치"));
S(P("실제 온실에서 가장 중요한 코드이다. 시뮬레이션에서는 장치를 잘못 켜도 숫자만 틀리지만, 실제로는 난방기와 냉방기가 함께 돌아 전기를 버리거나 약액 펌프가 멈추지 않아 작물이 죽는다. 그래서 **판단 코드와 릴레이 사이에 안전장치를 두고, 모든 명령이 이곳을 지나가게 했다.** 아래 순서가 곧 우선순위이며, 뒤의 규칙이 앞의 결과를 덮어쓴다."));
SP(table(["순서", "규칙", "하는 일", "설정 예"], [
  ["가장 먼저", "비상 정지", "비상 정지 신호가 있으면 모든 장치를 끄고 펄스를 취소한다", "비상 정지 파일"],
  ["첫째", "최소 유지 시간", "켠 장치는 최소 N분 켜 두고, 끈 장치는 최소 N분 쉬게 한다", "환기창 20분/20분, 냉방기 휴식 20분"],
  ["둘째", "센서 고장 대응", "고장 난 센서에 기대는 장치를 끈다 (온도 센서 고장 → 난방·냉방·환기 정지)", "센서별 의존 장치 목록"],
  ["셋째", "동시 동작 금지", "함께 켜지면 안 되는 쌍이 둘 다 요청되면 둘 다 끈다", "난방↔냉방, 산↔알칼리, 비료↔희석, 분무↔제습"],
  ["넷째", "펄스와 하루 한도", "약액 펌프·관수·진동수분기는 정해진 초만 돌리고, 하루 횟수를 넘으면 멈추고 경보한다", "산 투입 3초·하루 30회, 관수 120초·하루 12회"],
], [1.2, 1.8, 4.4, 2.6]));
S(H2("왜 펄스인가"));
S(P("시뮬레이션은 '산 투입 켬'을 10분 동안 켜 두는 것으로 계산했다. 실제 펌프를 10분 돌리면 pH가 한참 지나쳐 버린다. 그래서 약액 펌프는 3~20초만 돌리고, 다음 10분에 다시 재서 필요하면 또 돌린다. 하루 횟수 한도를 넘는다면 센서가 틀렸거나 약액 통이 빈 것이므로, 멈추고 사람을 부른다."));
S(H2("효과"));
S(P("최소 유지 시간 덕분에 같은 가상 날씨 5일 동안 환기창이 켜진 횟수가 **282회에서 164회로 42% 줄었다.** 앞 보고서에서 미해결로 남긴 문제 #2(환기창 채터링)를 실제 장비 코드에서 해결한 것이다. 안전장치가 판단을 바꾸면 그 이유(예: '환기창: 최소 가동 시간 유지')를 장치 동작 기록의 '판단 근거' 칸에 남긴다. 운영자는 '왜 이때 환기창이 안 닫혔는가'를 DB에서 바로 찾을 수 있다."));
S(H2("소프트웨어만 믿지 않는다"));
S(P("프로그램이 멈추면 소프트웨어 안전장치도 함께 멈춘다. 그래서 현장에서는 다음 세 가지를 배선으로 따로 갖춰야 한다."));
S(B("난방기에 독립된 과열 차단 온도조절기를 단다."));
S(B("릴레이 보드 전원을 직접 끊는 비상 정지 버튼을 단다."));
S(B("펌프·히터 회로마다 퓨즈나 차단기를 단다."));

// ================= 제8장 =================
S(CH("제8장 제어 서비스"));
S(P("제어 서비스는 벽시계의 :00, :10, :20 …마다 제어를 한 번씩 실행하고 그 사이에는 기다린다. 한 번의 실행은 시뮬레이션의 10분 한 걸음과 같은 순서로 돌고, 그 사이에 안전장치가 끼어 있다."));
const li = newList();
S(NL("센서 여섯 개를 읽고 DB에 기록한다. 응답이 없는 센서는 기록을 건너뛴다.", li));
S(NL("고장 난 센서를 찾는다. 새로 고장 나면 '심각', 회복되면 '안내' 경보를 한 번만 남긴다.", li));
S(NL("재배 일수로 생육 단계 목표값을 DB에서 읽는다. 관리자 사이트에서 고친 값이 다음 주기에 바로 반영된다.", li));
S(NL("앞 보고서의 판단 코드(온도·영양액·빛)에 물어 장치별 켬/끔 요청을 만든다.", li));
S(NL("안전장치를 거쳐 릴레이에 적용하고, 펌프는 펄스로 돌린다.", li));
S(NL("바뀐 장치 상태와 그 이유를 DB에 남기고 하루 통계를 쌓는다.", li));
S(NL("정해진 시각이면 하루 작업을 하고, 감시용 신호를 보낸다.", li));
S(H2("하루 작업"));
SP(table(["시각", "조건", "하는 일"], [
  ["09:00", "재배 70일째부터", "카메라 촬영 → 완숙 열매를 송이 순으로 수확 지시, 판정에 쓴 사진 보관"],
  ["12:00", "재배 50일째부터", "벌 방문 수 확인 → 부족하면 진동수분기 10분 가동, 벌통 교체 경보"],
  ["00:00", "매일", "하루 요약 저장(평균 온도, 목표 유지율, 빛 총량, LED 시간), 빛 계산 초기화"],
], [1.2, 2.2, 6.6], { center: [0] }));
S(H2("시뮬레이션과 달라진 점"));
S(B("**재시작해도 기록이 이어진다.** 시뮬레이션은 실행할 때마다 DB를 새로 만들었지만, 실제 서비스는 같은 파종일의 작기를 찾아 이어 쓴다. 정전 후 다시 켜져도 기록이 사라지지 않는다."));
S(B("**관수를 실제로 한다.** 앞 보고서의 코드에는 관수 시각 계산만 있고 실제로 부르는 곳이 없었다. 이번에 이를 발견해 낮 시간 매 정시에 관수 밸브를 120초씩 연다."));
S(B("**가짜 고온 경보를 없앴다(문제 #5).** 낮↔밤 목표가 바뀐 뒤 30분 동안은 고온 경보를 미룬다."));
S(B("**빛 센서가 고장 나면 빛 계산을 멈춘다.** 고장 값을 더하면 그날 하루 빛 총량이 끝까지 의미를 잃기 때문이다."));
S(B("**어떤 경우에도 멈출 때는 모두 끈다.** 종료 신호를 받거나 한 주기에서 예상하지 못한 오류가 나면 모든 장치를 끄고 펄스용 타이머도 취소한다."));
S(B("**멈춘 것을 알아차린다.** 주기마다 systemd에 '살아 있음'을 알린다. 15분 동안 신호가 없으면 systemd가 서비스를 다시 시작한다."));

// ================= 제9장 =================
S(CH("제9장 시험과 결과"));
S(P("장비 없이도 실제 코드를 그대로 시험할 수 있도록, 장치를 가짜로 바꿔 끼우고 가상 시계로 시간을 돌렸다. **시험 50개(기존 23개와 새 27개)가 모두 통과했다.** 기존 23개가 그대로 통과했다는 것은 판단 코드가 바뀌지 않았다는 뜻이다."));
SP(table(["시험 파일", "개수", "확인한 것"], [
  ["tests/test_hw.py", "12", "레지스터 값 변환(음수·배율·32비트), 센서 하나 고장 시 '값 없음'과 재시도 횟수, 설정 누락 거부, pymodbus 옛 버전 호환, 실제 Modbus TCP 통신, 릴레이 켜고 끄기·중복 핀 거부·종료 시 모두 끔, 벌통 계수, 합성 사진에서 열매 찾기·주황 열매 제외"],
  ["tests/test_safety.py", "7", "동시 동작 금지, 최소 유지 시간, 센서 고장 시 안전 상태, 고장이 최소 유지 시간보다 우선, 펄스·하루 한도·경보 1회·다음 날 초기화, 짝 펄스 동시 요청, 비상 정지"],
  ["tests/test_service.py", "8", "하루 운전과 하루 요약, 난방·냉방 동시 가동 0회, 재시작 시 같은 작기 이어 쓰기, 센서 고장 경보 1회와 회복 안내, 비상 정지 파일, DB 목표값 반영, 수확·꽃가루받이 하루 작업, 경보 유예, 환기창 채터링 감소"],
  ["기존 tests/", "23", "판단 코드와 DB — 그대로 통과"],
], [2.4, 0.9, 6.7], { monoCols: [0], center: [1] }));
S(H2("실제 통신 시험"));
S(P("시험 안에 작은 Modbus TCP 서버를 띄우고, 현장에서 쓸 pymodbus 통신 라이브러리가 그 서버와 실제로 바이트를 주고받게 했다. 중간에 pH 센서가 응답을 멈추게 하자 그 값만 '값 없음'이 되는 것까지 확인했다. pymodbus에 들어 있는 시험용 서버는 4.0 버전으로 바뀌는 중이라 쓰지 않았다."));
S(H2("시험하면서 찾아 고친 문제"));
SP(table(["발견 방법", "문제", "고친 내용"], [
  ["가짜 장치로 3일 시운전", "감시 신호 파일의 폴더가 없으면 매 주기 오류가 나서 모든 장치가 10분마다 꺼졌다", "감시 신호 실패는 경고만 남기고 제어는 계속한다"],
  ["가짜 장치로 3일 시운전", "약액 펌프 펄스가 가상 온실에 반영되지 않아 pH가 계속 올라 거짓 '센서 이상'이 났다", "가짜 장치가 지난 10분 동안 돈 펄스를 반영한다"],
  ["카메라 시험", "기존 RGB 규칙이 주황 열매를 완숙으로 판정했다", "카메라는 색상(Hue)으로 빨강을 판정한다"],
  ["센서 고장 시험", "응답 없는 센서 값을 DB에 넣다가 주기 전체가 실패했다", "값이 없는 센서는 기록을 건너뛰고 경보만 남긴다"],
], [2.2, 4.2, 3.6]));
S(P("네 문제 모두 실제 온실이었다면 장치가 멈추거나 덜 익은 열매를 따는 사고로 이어졌을 것이다. 장비를 사기 전에 가짜 장치로 먼저 돌려 본 덕분에 미리 찾을 수 있었다."));

// ================= 제10장 =================
S(CH("제10장 설치와 현장 시운전"));
S(P("라즈베리파이 한 대에 제어 서비스를 systemd로 설치해 24시간 돌리고, 장치를 하나씩 연결해 가며 시운전한다. 장비 없이 먼저 해 볼 수 있는 것은 가짜 장치 실행(dry-run)이다."));
S(H2("장비 없이 먼저 돌려 보기"));
SP(codeBox(
`pip install -r requirements-hw.txt
cp config/farm.example.toml config/farm.toml
python -m smartfarm.service --config config/farm.toml --dry-run --days 3 --db output/dry.db
python -m pytest -q        # 50 passed`));
S(H2("라즈베리파이에 설치"));
SP(codeBox(
`sudo useradd -r -m -d /opt/cherry-tomato-smartfarm smartfarm
sudo usermod -aG gpio,dialout,video smartfarm
sudo -u smartfarm git clone https://github.com/ihyewon0111/cherry-tomato-smartfarm.git /opt/cherry-tomato-smartfarm
cd /opt/cherry-tomato-smartfarm && sudo -u smartfarm git checkout v3.0
sudo apt install -y python3-venv python3-picamera2
sudo -u smartfarm python3 -m venv --system-site-packages .venv
sudo -u smartfarm .venv/bin/pip install -r requirements-hw.txt
sudo -u smartfarm cp config/farm.example.toml config/farm.toml   # 센서 주소·핀 번호 수정
sudo cp deploy/smartfarm.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now smartfarm
journalctl -u smartfarm -f      # 실행 기록 보기`));
S(P("비상 정지는 `/run/smartfarm/estop` 파일이 있으면 걸린다. 현장 버튼이 이 파일을 만들게 하거나, 더 확실하게는 버튼이 릴레이 보드 전원을 직접 끊도록 배선한다."));
S(H2("현장 시운전 순서"));
const li2 = newList();
S(NL("릴레이 출력선을 장치에서 떼어 둔 채 서비스를 하루 돌리고, 기록(DB·로그)에 이상이 없는지 본다.", li2));
S(NL("센서만 연결해 휴대용 측정기 값과 비교하고, 설정 파일의 배율·주소를 맞춘다.", li2));
S(NL("장치를 하나씩 연결하며 켜짐/꺼짐을 확인한다. 난방기와 냉방기가 함께 켜지지 않는지 확인한다.", li2));
S(NL("센서 선을 일부러 뽑아 '센서 이상' 경보와 안전 상태 전환을 확인하고, 비상 정지를 시험한다.", li2));
S(NL("하루 무인 운전 후 기록을 검토하고 본 운전에 들어간다.", li2));
S(H2("관제 화면(v2.0)과 함께 쓰기"));
S(P("관제 웹은 제어 서비스가 쓰는 DB를 읽기만 하면 된다. 웹 서버를 켤 때 `FARM_DB=output/farm.db`로 지정하면 실제 센서 값이 관제 화면에 나오고, 관리자 사이트에서 고친 목표값은 서비스가 다음 10분 주기부터 쓴다. 이를 위해서는 v2.0을 GitHub에 올린 뒤 v3.0 브랜치와 합쳐야 한다. v3.0은 새 파일만 추가했으므로 두 버전은 충돌 없이 합쳐진다."));

// ================= 제11장 =================
S(CH("제11장 남은 과제와 맺음말"));
S(P("가장 중요한 점은 **이 코드가 장비 없이 검증되었고, 실제 센서·릴레이에 연결해 돌려 본 적은 아직 없다**는 것이다. Modbus 통신은 실제 프로토콜로 시험했지만, 실제 센서의 주소·배율과 GPIO 배선은 「설치와 현장 시운전」 장의 시운전 순서에 따라 확인해야 한다."));
SP(table(["과제", "지금 상태", "해야 할 일"], [
  ["센서 주소·배율", "설정 파일에 예시 값", "산 센서의 데이터시트로 확정하고 휴대용 측정기로 대조"],
  ["현장 보정값", "벌의 '한 번에 들르는 꽃 수', 하루 개화 수는 설정 값", "현장에서 직접 세어 보정, 개화 수는 카메라 자동화 검토"],
  ["열매 인식", "색으로 찾기, 초록 열매는 못 찾음", "실제 사진을 모아 학습한 객체 검출 모델(YOLO 등)로 교체"],
  ["모종 시기 온도(문제 #3)", "온실 전체를 데우는 구조 그대로", "육묘상 가온 매트를 별도 장치·별도 목표로 추가"],
  ["정전·통신 단절", "릴레이 NO 접점으로 꺼짐, systemd 재시작", "라즈베리파이용 소형 UPS, 휴대폰 경보(심각 등급) 연동"],
  ["보안", "외부 공개 설정 없음", "웹을 밖에 열 때 HTTPS·강한 비밀번호, 라즈베리파이 SSH는 키 로그인만"],
  ["목표값", "시뮬레이션용으로 단순화한 값", "실제 재배 기록으로 품종·지역에 맞게 보정"],
  ["버전 합치기", "v3.0은 v1.3 위의 별도 브랜치", "v2.0을 먼저 올린 뒤 합침"],
], [2.2, 3.6, 4.2]));
S(H2("맺음말"));
S(P("앞 보고서에서 '센서 부분만 바꾸면 실제 장비에 쓸 수 있게' 층을 나누어 둔 설계가 이번 작업에서 실제로 효과를 냈다. 판단 코드를 한 줄도 고치지 않고 실제 장비용 코드를 붙일 수 있었고, 기존 시험 23개가 그대로 통과해 이를 증명했다."));
S(P("동시에, 시뮬레이션에서는 드러나지 않던 문제가 실제 장비를 가정하자 여럿 보였다. 주황 열매를 완숙으로 보는 판정 규칙, 10분 동안 켜 두면 위험한 약액 펌프, 감시 신호 하나의 실패가 모든 장치를 끄는 구조가 그 예이다. 이 문제들은 실제 장비를 사기 전에 가짜 장치로 먼저 돌려 본 덕분에 찾을 수 있었다. 다음 단계는 실제 센서 하나부터 연결해 시운전하는 것이다."));
S(P("저장소: github.com/ihyewon0111/cherry-tomato-smartfarm (실제 장비 코드는 hardware-v3 브랜치, 태그 v3.0)", { run: { size: 18, color: "555555" } }));

// ---------- 문서 ----------
const hdr = () => ({ default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "B7C4BC", space: 4 } }, children: [run("방울토마토 스마트팜 실제 구현 보고서 v3.0", { size: 16, color: "6B8F78" })] })] }) });
const ftr = () => ({ default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ["- ", PageNumber.CURRENT, " -"], font: FONT, size: 18, color: "777777" })] })] }) });
const sections = [];
let cur = [], orient = "portrait", first = true;
const flushSec = () => {
  const page = { size: { width: 11906, height: 16838, orientation: orient === "landscape" ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: 1300, bottom: 1200, left: 1134, right: 1134 } };
  sections.push({ properties: { page, titlePage: first }, headers: hdr(), footers: ftr(), children: cur });
  first = false; cur = [];
};
for (const c of ch) { if (c && c.__section) { flushSec(); orient = c.__section; } else cur.push(c); }
flushSec();
const hstyle = (size, color, before, after) => ({ run: { font: FONT, size, bold: true, color }, paragraph: { spacing: { before, after }, keepNext: true } });
const doc = new Document({
  creator: "student", title: "방울토마토 스마트팜 실제 구현 보고서",
  styles: {
    default: { document: { run: { font: FONT, size: 20 } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, ...hstyle(32, C_MAIN, 0, 240), paragraph: { spacing: { before: 0, after: 240 }, keepNext: true, outlineLevel: 0, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: C_MAIN, space: 6 } } } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, ...hstyle(26, "222222", 320, 140), paragraph: { spacing: { before: 320, after: 140 }, keepNext: true, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true, ...hstyle(22, C_MAIN, 220, 100), paragraph: { spacing: { before: 220, after: 100 }, keepNext: true, outlineLevel: 2 } },
    ],
  },
  numbering: { config: [
    { reference: "bul", levels: [
      { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 260 } } } },
      { level: 1, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 800, hanging: 260 } } } }] },
    { reference: "num", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 300 } } } }] },
    ...["sd1", "gh"].map((r) => ({ reference: r, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 300 } } } }] })),
    { reference: "num1", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1)", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 300 } } } }] },
  ] },
  sections: sections,
});
const out = path.join(ROOT, "방울토마토_스마트팜_실제구현보고서.docx");
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(out, b); console.log("saved", out, b.length); });

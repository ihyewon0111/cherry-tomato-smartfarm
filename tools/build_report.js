// 시스템 구축 보고서(.docx) 생성 스크립트 — 저장소의 실제 파일을 읽어 보고서에 넣는다.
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
    else parts.push(new TextRun({ text: s.slice(1, -1), font: MONO, size: 19, color: "7B2D26" }));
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

// ---------- 데이터 읽기 ----------
const promptLog = rd("prompts/PROMPT_LOG.md");
function promptBlocks() {
  // "## Pn. 제목" → 제목, ``` 블록, → 산출물 줄
  const secs = promptLog.split(/\n## /).slice(1);
  return secs.map((s) => {
    const title = s.split("\n")[0].trim();
    const code = (s.match(/```\n([\s\S]*?)```/) || [, ""])[1];
    const out = (s.match(/→ (산출물.*)/) || [, ""])[1];
    return { title, code, out };
  });
}
const prompts = promptBlocks();
const sum1 = JSON.parse(rd("docs/results/summary_v0.1.json")).summary;
const sum2 = JSON.parse(rd("docs/results/summary_v0.2.json")).summary;

// 각 프롬프트별: 의도·AI 결과·내가 검토/수정한 점
const promptNotes = {
  P0: ["과제 요구사항 원문을 그대로 입력했다. 한 번에 보고서를 받으면 내용이 얕아지므로, 이후 단계를 나누어 지시했다."],
  P1: ["**의도**: 6단계 손작업을 시스템 요구사항으로 바꾸는 '번역' 단계. 역할(시스템 분석가)과 출력 형식(표·ID·우선순위)을 정해 주었다.",
       "**검토/수정**: 벌 수정(FR-05)의 우선순위를 '상'에서 '중'으로 낮췄다. 토마토는 자가수분 작물이라 진동수분기로 대체할 수 있기 때문이다."],
  P2: ["**의도**: 하드웨어가 바뀌어도 제어 로직은 그대로 쓸 수 있도록 계층과 모듈을 분리했다.",
       "**검토/수정**: 목표값이 여러 파일에 흩어지면 바꿀 때 놓치기 쉬우므로 `config.py` 한 곳에 모으도록 명시했다."],
  P3: ["**의도**: 실제 장비가 없으니 seed를 고정한 시뮬레이터를 만들어, 같은 조건에서 비교 실험을 할 수 있게 했다.",
       "**검토/수정**: 각 파일 docstring에 손작업 번호와 요구사항 ID를 쓰게 해서 요구사항 추적성을 확보했다."],
  P4: ["**의도**: '벌'을 무조건 기계로 바꾸지 않고, 실제 시설 재배처럼 뒤영벌을 주로 쓰고 진동수분기로 보조하는 구조로 정했다."],
  P5: ["**의도**: 남은 두 손작업(파종·수확)을 구현하고 10분 주기 통합 루프로 연결해 첫 실행 가능 버전(v0.1)을 만들었다.",
       `**결과**: 90일 실행 결과 발아율 ${sum1.germination_rate}%, 평균 DLI ${sum1.avg_dli}, LED ${sum1.total_led_hours}시간, 수확 ${sum1.total_harvested}과.`],
  P6: ["**의도**: 경계값(히스테리시스 구간, 야간 목표, 고온 시 진동수분, 빈 입력) 위주로 테스트를 작성하게 했다. → 16건 통과."],
  P7: ["**의도**: 결과 CSV를 직접 읽다가 육묘기 DLI가 목표(12)를 넘는데도 LED가 켜지는 이상한 점을 발견했다.",
       "**핵심**: 바로 고치게 하지 않고, 먼저 문제를 재현하는 '실패하는 테스트'를 만들게 했다(1 failed). 고친 뒤 같은 테스트가 통과하는 것으로 수정을 증명할 수 있다."],
  P8: ["**결과**: 같은 seed로 90일 비교 시 LED 사용 327.6h → 242.6h(약 26% 절감), 평균 DLI는 목표 수준 유지. 17건 모두 통과."],
  P9: ["**의도**: 보고서에 들어갈 그림을 손으로 그리지 않고 스크립트로 만들어서 데이터가 바뀌면 다시 생성할 수 있게 했다."],
  P10: ["**의도**: 작업 단위로 커밋하고 Conventional Commits 접두어(feat/fix/test/docs)로 이력을 읽기 쉽게 했다. v1.0 태그."],
  P11: ["**의도**: FR-07(이력 저장)을 DB로 구현. 구동기 이력은 '상태가 바뀔 때만' 저장하라고 조건을 걸었다.",
        "**결과**: DB를 붙여도 시뮬레이션 수치가 v0.2와 완전히 같음을 확인. 처음 작성한 DB 테스트 1건이 실패(75일까지는 수확 전) → 기간을 100일로 고쳐 23건 통과."],
  P12: ["**의도**: 다이어그램을 '실제 코드의 호출 순서 그대로' 그리게 해서 설계 문서와 코드가 어긋나지 않게 했다. Mermaid 원본(.mmd)도 함께 보관한다."],
  P13: ["**의도**: DB에 쌓인 데이터를 SQL로 분석했다.",
        "**결과**: 새 문제 2개 발견 → 이슈 #2(환기창 ON/OFF가 120일간 6,670회, 채터링), 이슈 #3(육묘기 온도 유지율 44.6%). DB가 단순 저장소가 아니라 문제를 찾는 도구라는 것을 체감했다."],
  P14: ["**의도**: 산출물을 모두 모아 보고서로 정리. 이 보고서 자체도 `tools/build_report.js` 스크립트가 저장소의 실제 파일을 읽어 생성한다."],
};

// ---------- 문서 본문 ----------
const ch = [];

// 표지
ch.push(new Paragraph({ spacing: { before: 2200 }, alignment: AlignmentType.CENTER, children: [run("SYSTEM CONSTRUCTION REPORT", { size: 22, color: "6B8F78", bold: true, characterSpacing: 40 })] }));
ch.push(new Paragraph({ spacing: { before: 300, after: 200 }, alignment: AlignmentType.CENTER, children: [run("방울토마토 스마트팜", { size: 56, bold: true, color: C_MAIN })] }));
ch.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [run("시스템 구축 보고서", { size: 48, bold: true })] }));
ch.push(new Paragraph({ spacing: { before: 300 }, alignment: AlignmentType.CENTER, border: { top: { style: BorderStyle.SINGLE, size: 8, color: C_MAIN, space: 12 } }, children: [run("시스템 제안서 · 개발 계획서 · 개발 완료 보고서 통합본", { size: 24, color: "444444" })] }));
ch.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 1400 }, children: [run("(중간 과제 진행 보고서 — 프롬프트 스크립트 및 중간 산출물 포함)", { size: 20, color: "777777" })] }));
const coverRows = [["과목명", ""], ["담당 교수", ""], ["학과 / 학번", ""], ["성명", ""], ["제출일", "2026년 11월 6일"], ["문서 버전", "v1.1 (Git 태그 v1.1)"]];
ch.push(new Table({ width: { size: 6000, type: WidthType.DXA }, columnWidths: [1800, 4200], alignment: AlignmentType.CENTER,
  rows: coverRows.map(([a, b]) => new TableRow({ children: [cell(a, 1800, { fill: C_HEAD, bold: true, align: AlignmentType.CENTER, size: 20 }), cell(b, 4200, { size: 20 })] })) }));
ch.push(brk());

// 문서 이력 + 목차
ch.push(new Paragraph({ spacing: { after: 120 }, children: [run("문서 개정 이력", { bold: true, size: 26, color: C_MAIN })] }));
ch.push(...table(["버전", "일자", "내용", "Git"], [
  ["v0.1", "2026-11-06", "요구사항 정의, 6개 모듈 + 통합 제어 루프, 단위 테스트 16건", "ad5aef4, 6f8602b"],
  ["v0.2", "2026-11-06", "이슈 #1 수정(LED 과다 점등), 시뮬레이션 120일", "70a51d9"],
  ["v1.0", "2026-11-06", "보고서용 그림, 프롬프트 기록", "e83ae27 (tag v1.0)"],
  ["v1.1", "2026-11-06", "DB 설계·구현(13개 테이블), 시퀀스 다이어그램 4종, ERD, DB 분석", "4a5e8c9 ~ bc5f96d (tag v1.1)"],
], [1, 1.6, 5, 2.4]));
ch.push(new Paragraph({ spacing: { before: 200, after: 120 }, children: [run("목차", { bold: true, size: 26, color: C_MAIN })] }));
ch.push(new TableOfContents("목차", { hyperlink: true, headingStyleRange: "1-2" }));
ch.push(P("※ Word에서 목차가 비어 보이면 목차 위에서 마우스 오른쪽 → '필드 업데이트'를 누르세요.", { run: { size: 16, color: "888888" } }));

// ===== 0부: 작업 과정 & 프롬프트 =====
ch.push(H1("제0부. 작업 과정과 프롬프트 스크립트"));
ch.push(P("이 보고서는 결과물보다 **결과물을 만들어 간 과정**을 먼저 보여 주기 위해 프롬프트 스크립트를 맨 앞에 두었다. 생성형 AI(Claude)에 한 번에 보고서를 요청하지 않고, 실제 소프트웨어 개발 절차(분석 → 설계 → 구현 → 테스트 → 검토·수정 → 형상관리 → 문서화)대로 14단계로 나누어 지시했다. 각 단계의 결과는 파일로 저장하고 Git에 커밋했으므로, 모든 중간 산출물은 저장소에서 다시 확인할 수 있다."));
ch.push(H2("0.1 AI 협업 원칙"));
ch.push(B("**단계 분할**: 한 프롬프트에는 한 가지 목표만 준다. 결과를 확인한 뒤 다음 단계로 넘어간다."));
ch.push(B("**역할·형식 지정**: \"너는 시스템 분석가야\", \"ID를 붙여 표로\"처럼 역할과 출력 형식을 구체적으로 적는다."));
ch.push(B("**검증 가능한 결과 요구**: 코드에는 반드시 테스트를, 수정에는 수정 전/후 비교 수치를 요구한다."));
ch.push(B("**사람이 검토**: AI 결과를 그대로 쓰지 않고 CSV·DB를 직접 확인해 문제를 찾고(P7, P13) 다시 지시한다."));
ch.push(B("**모두 기록**: 프롬프트는 `prompts/PROMPT_LOG.md`, 결과물은 Git 커밋으로 남긴다."));
ch.push(H2("0.2 전체 작업 흐름 한눈에 보기"));
ch.push(...table(["단계", "프롬프트", "개발 공정", "주요 산출물", "Git 커밋"], [
  ["1", "P0~P1", "요구 분석", "README.md, requirements.md", "51635da"],
  ["2", "P2", "아키텍처 설계", "config.py, 구성도 초안", "51635da"],
  ["3", "P3", "구현", "sensors.py, light/climate/nutrient.py", "73d6c3c"],
  ["4", "P4", "구현", "pollination.py", "4318899"],
  ["5", "P5", "구현·통합", "seeding.py, harvest.py, main.py, summary_v0.1.json", "ad5aef4"],
  ["6", "P6", "테스트", "test_controllers.py, test_v0.1.txt (16 passed)", "6f8602b"],
  ["7", "P7", "검토(리뷰)", "이슈 #1, test_issue1_fail.txt (1 failed)", "70a51d9"],
  ["8", "P8", "수정·재검증", "light.py v0.2, summary_v0.2.json, test_v0.2.txt", "70a51d9"],
  ["9", "P9", "시각화", "make_charts.py, fig_*.png 4종", "e83ae27"],
  ["10", "P10", "형상관리", "커밋 이력, 태그 v1.0, CHANGELOG.md", "e83ae27"],
  ["11", "P11", "DB 설계·구현", "db.py, schema.sql, test_db.py", "4a5e8c9, 4f1dafb"],
  ["12", "P12", "설계 문서화", "시퀀스 다이어그램 4종, ERD (.mmd/.png)", "f3a28af"],
  ["13", "P13", "데이터 분석", "queries.sql, query_results_v1.1.txt, ISSUES.md", "7926b08"],
  ["14", "P14", "보고서", "build_report.js, 본 보고서(.docx)", "bc5f96d 이후"],
], [0.7, 1.1, 1.5, 4.6, 1.8], { center: [0, 1], zebra: true }));
ch.push(...img("docs/figures/fig_architecture.png", 560, "그림 0-1. 최종 시스템 4계층 구성도 (P2 → P9에서 생성)"));

ch.push(H2("0.3 프롬프트 스크립트 전문"));
ch.push(P("아래 P0은 실제로 처음 입력한 요청 원문이고, P1~P14는 그 요청을 단계별로 수행하기 위해 사용한 지시 프롬프트이다. 각 프롬프트 아래에 의도, 결과, 그리고 내가 검토하고 수정한 점을 적었다."));
for (const pr of prompts) {
  const id = pr.title.split(".")[0];
  ch.push(H3(pr.title));
  ch.push(...codeBox(pr.code, { prompt: true, fill: "F1F7F3" }));
  for (const n of promptNotes[id] || []) ch.push(B(n));
  if (pr.out) ch.push(new Paragraph({ spacing: { before: 60, after: 160 }, children: [run("▶ ", { color: C_ACC, bold: true }), ...rich(pr.out.replace(/^산출물:\s*/, "산출물: "), { size: 18, color: "333333" })] }));
}
ch.push(H2("0.4 프롬프트를 쓰면서 배운 점"));
ch.push(...table(["처음 방식", "바꾼 방식", "효과"], [
  ["\"스마트팜 보고서 써줘\"처럼 한 번에 요청", "분석·설계·구현·테스트를 단계별로 나누어 요청", "단계마다 결과를 검토할 수 있고, 잘못된 부분만 다시 시킬 수 있음"],
  ["\"코드 짜줘\"", "\"요구사항 ID를 docstring에 쓰고, 테스트도 같이\"", "요구사항-코드-테스트 추적이 가능해짐"],
  ["\"버그 고쳐줘\"", "\"고치기 전에 실패하는 테스트부터 만들어\"", "수정이 실제로 효과가 있었는지 증명 가능 (#1)"],
  ["\"좋아졌어?\"", "\"같은 seed로 수정 전/후 수치 비교\"", "LED 26% 절감처럼 정량적 근거 확보"],
  ["\"다이어그램 그려줘\"", "\"실제 코드의 함수 호출 순서 그대로\"", "문서와 코드가 어긋나지 않음"],
], [3, 3.4, 3.6]));

// ===== 1부: 제안서 =====
ch.push(H1("제1부. 시스템 제안서"));
ch.push(H2("1.1 제안 배경 및 목적"));
ch.push(P("방울토마토는 파종부터 첫 수확까지 약 3~4개월이 걸리고, 그 동안 온도·광·양액을 매일 관리해야 하는 노동 집약적 작물이다. 사람이 손으로 하면 관리자의 경험에 따라 품질이 달라지고, 야간·주말 관리가 어려우며, 무엇을 언제 했는지 기록이 남지 않는다."));
ch.push(P("본 제안의 목적은 RFP가 제시한 **손농사 6단계**(씨 뿌리기, 햇빛, 온도 유지, 영양액, 벌 수정, 손 수확)를 각각 센서·구동기·제어 소프트웨어로 대체하고, 모든 측정값과 제어 이력을 DB에 남겨 **데이터로 관리되는 재배**를 가능하게 하는 것이다."));
ch.push(H2("1.2 손농사 6단계 → 스마트팜 대응 분석 (RFP 1항)"));
ch.push(...table(["손작업", "손으로 할 때의 문제", "스마트팜 대체 기술", "센서 / 구동기", "제어 목표"], [
  ["① 씨 뿌리기", "발아 온·습도 유지가 어렵고 발아율이 들쭉날쭉", "128공 트레이 육묘 + 발아 환경 감시", "온습도 센서 / 가온 매트, 포그", "25~28℃, 습도 85~95%, 4~8일 발아"],
  ["② 햇빛 비추기", "흐린 날·겨울철 광량 부족을 알 수 없음", "일적산광량(DLI) 기반 LED 보광", "PAR 센서 / LED 보광등", "DLI 12~22 mol/m²/일, 광주기 16h"],
  ["③ 온도 유지", "밤·새벽 저온, 한낮 고온 대응이 늦음", "히스테리시스 냉난방 + 환기 + CO₂ 시비", "온도·습도·CO₂ 센서 / 난방기, 냉방기, 환기창, CO₂ 발생기", "주간 22~26℃, 야간 15~18℃"],
  ["④ 영양액 공급", "EC·pH를 감으로 맞춰 과다/부족 발생", "EC/pH 자동 도징 + 관수 스케줄", "EC·pH 센서 / A·B 원액·산·알칼리 펌프, 관수 밸브", "EC 2.0~3.0 dS/m, pH 5.5~6.5"],
  ["⑤ 벌의 수정", "벌 활동이 날씨에 좌우되어 착과 불량", "뒤영벌 활동 감시 + 진동수분기 보조", "벌통 방문 계수, 온도·조도 / 진동수분기", "꽃당 방문 3회 이상, 수분율 85% 이상"],
  ["⑥ 손 수확", "숙도 판단이 사람마다 다르고 수확 시기를 놓침", "영상 적색 비율 기반 숙도 판정 + 수확 지시", "RGB 카메라 / 수확 로봇 또는 작업자 지시", "적색 비율 80% 이상 수확, 화방 순"],
], [1.2, 2.1, 2.2, 2.4, 2.1], { zebra: true }));
ch.push(H2("1.3 제안 시스템 개요"));
ch.push(P("시스템은 4계층으로 구성한다. 하드웨어가 바뀌어도 위 계층은 그대로 쓰도록 계층 간 인터페이스를 고정했다(NFR-03)."));
ch.push(...table(["계층", "구성 요소", "역할"], [
  ["① 현장 장치", "센서 6종(온도·습도·CO₂·PAR·EC·pH), 구동기 12종, 카메라, 벌통", "측정과 물리적 제어"],
  ["② 네트워크/게이트웨이", "RS-485(Modbus) / Wi-Fi, 엣지 게이트웨이", "장치 데이터 수집·명령 전달"],
  ["③ 제어 소프트웨어", "통합 제어 루프(10분), 6개 제어 모듈, DB(SQLite→PostgreSQL)", "판단·기록·경보"],
  ["④ 서비스", "일일 리포트(CSV/JSON), 경보, 대시보드(향후)", "관리자에게 정보 제공"],
], [2, 5, 3]));
ch.push(H2("1.4 요구사항 정의"));
ch.push(label("기능 요구사항 (FR)"));
ch.push(...table(["ID", "요구사항", "대응 손작업", "우선순위"], [
  ["FR-01", "육묘 트레이의 발아 온도(25~28℃)·습도(85~95%) 유지", "씨 뿌리기", "상"],
  ["FR-02", "일적산광량(DLI) 목표 미달 시 LED 보광 자동 점등", "햇빛", "상"],
  ["FR-03", "주간 22~26℃ / 야간 15~18℃ 유지 (난방·냉방·환기)", "온도 유지", "상"],
  ["FR-04", "양액 EC 2.0~3.0 dS/m, pH 5.5~6.5 자동 조정", "영양액", "상"],
  ["FR-05", "개화 감지 시 뒤영벌 활동 관리, 부족 시 진동수분 보조", "벌 수정", "중"],
  ["FR-06", "과실 색상(적색 비율)으로 숙도 판정 후 수확 대상 목록 생성", "손 수확", "중"],
  ["FR-07", "모든 센서값·제어 이력 DB 저장 및 일일 리포트", "공통", "중"],
  ["FR-08", "임계치 이탈 시 경보", "공통", "상"],
], [1, 5.5, 1.8, 1.2], { center: [0, 3] }));
ch.push(label("비기능 요구사항 (NFR)"));
ch.push(...table(["ID", "요구사항"], [
  ["NFR-01", "제어 주기 10분 이하"], ["NFR-02", "센서 이상값(측정 범위 밖)은 제어에 쓰지 않고 경보"],
  ["NFR-03", "모듈 단위 교체 가능 (센서/제어기 분리 설계)"], ["NFR-04", "핵심 제어 로직의 분기를 단위 테스트로 검증"],
  ["NFR-05", "이력 DB는 표준 SQL만 사용 (SQLite → PostgreSQL 이전 가능)"],
], [1.2, 8.8], { center: [0] }));
ch.push(H2("1.5 기대 효과"));
ch.push(B("**노동 절감**: 6단계 중 감시·판단 작업이 자동화되어 사람은 수확·정식 같은 물리 작업과 예외 처리에 집중한다."));
ch.push(B("**에너지 절감**: 남은 자연광을 예측해 LED를 켜는 방식으로 90일 기준 LED 사용 시간을 약 26% 줄였다(시뮬레이션)."));
ch.push(B("**품질 균일화**: 생육 단계별 목표값을 데이터로 관리하고, 숙도를 같은 기준(적색 80%)으로 판정한다."));
ch.push(B("**기록과 개선**: 모든 이력이 DB에 남아 SQL로 문제를 찾을 수 있다(이슈 #2·#3은 DB 분석으로 발견)."));

// ===== 2부: 배운 것 =====
ch.push(H1("제2부. 시스템 설계·분석에서 배운 것 (RFP 2항)"));
ch.push(...callout("작성 안내", ["이 부분은 과제 2항(본인이 배운 것)에 해당합니다. 아래 내용은 이번 작업 과정에서 실제로 겪은 일을 바탕으로 정리한 초안이므로, 제출 전에 본인의 말투와 경험으로 다듬어 주세요."]));
const learned = [
  ["1. 요구사항은 '번역'이다", "처음에는 '스마트팜을 만든다'가 너무 막연했다. 손농사 6단계를 하나씩 '무엇이 문제인가 → 무엇으로 대신할까 → 무엇을 재고 무엇을 움직일까 → 목표값은 얼마인가'로 쪼개자 요구사항(FR-01~08)이 자연스럽게 나왔다. 요구사항에 ID를 붙여 두니 코드 docstring, 테스트, 보고서가 모두 같은 ID로 연결되어 \"이 기능이 어디서 구현되고 어떻게 검증되었는가\"를 바로 답할 수 있었다. 이것이 요구사항 추적성(traceability)의 의미라는 것을 알게 되었다."],
  ["2. 계층과 모듈을 나누는 이유", "센서 계층을 시뮬레이터로 만들었지만, 제어기는 Reading이라는 데이터만 받도록 했기 때문에 나중에 실제 Modbus 센서 드라이버로 바꿔도 제어 코드는 그대로 쓸 수 있다. '바뀔 가능성이 큰 부분(하드웨어)'과 '안정적인 부분(제어 규칙)'을 분리하는 것이 설계의 핵심이라는 것을 배웠다. 목표값을 config.py 한 곳에 모은 것도 같은 이유다."],
  ["3. 제어는 '상태'를 다루는 일", "온도가 목표 아래면 켜고 위면 끄는 단순 규칙은 경계에서 장치가 계속 켜졌다 꺼진다. 난방·냉방에는 0.5℃ 히스테리시스를 넣어 해결했지만, 환기창에는 넣지 않아 DB 분석에서 120일간 6,670번 ON 되는 채터링(이슈 #2)이 드러났다. 같은 원리를 모든 구동기에 일관되게 적용해야 한다는 것을 데이터로 확인했다."],
  ["4. 시퀀스 다이어그램은 '누가 언제 누구를 부르는가'", "클래스 목록만으로는 시스템이 어떻게 움직이는지 보이지 않았다. 10분 주기 루프를 시퀀스 다이어그램으로 그리자 센서 읽기 → 범위 검사 → 3개 제어기 판단 → 구동 → 기록 순서와, 예외 상황(alt/opt)이 언제 생기는지가 한 장에 보였다. 특히 실제 코드의 함수 호출 순서대로 그리게 하니 문서와 코드가 서로를 검증하는 역할을 했다."],
  ["5. DB 설계는 무엇을 남길지 정하는 일", "모든 것을 10분마다 저장하면 편하지만 데이터가 폭증한다. 센서값은 시계열로 모두 남기되(103,680건), 구동기는 상태가 바뀔 때만 남기도록(32,532건, 매번 저장 대비 약 84% 감소) 설계했다. 마스터 테이블(농장·구역·센서·구동기·생육단계)과 이력 테이블을 나누고 외래키로 묶으니, 'A동 1베드의 온도 센서가 10월 1일에 측정한 값'처럼 의미 있는 질의가 가능해졌다."],
  ["6. 테스트가 먼저면 수정이 증명된다", "LED 과다 점등 문제를 발견했을 때 바로 고치지 않고 실패하는 테스트를 먼저 만들었다. 수정 후 그 테스트가 통과하는 것으로 '고쳐졌다'를 증명할 수 있었고, 이후 수정이 다시 문제를 만들지 않는지도 자동으로 확인된다(회귀 테스트). 반대로 내가 쓴 DB 테스트가 틀린 가정(75일이면 수확이 있을 것)을 하고 있다는 것도 테스트 실패로 알게 되었다."],
  ["7. 형상관리는 과정의 증거", "작업마다 의미 있는 단위로 커밋하니 Git 이력 자체가 개발 일지가 되었다. 'fix(light): … (#1)'처럼 커밋 메시지에 이슈 번호를 적으면 문제-수정-검증의 연결을 나중에도 추적할 수 있다."],
  ["8. 시뮬레이션의 한계를 인정하기", "모든 결과는 단순화한 온실 모델에서 나온 수치이므로 실제 수확량이나 에너지 절감률로 그대로 주장할 수 없다. 대신 같은 조건(seed)에서 설계안 A와 B를 비교하는 데는 충분히 유용하다는 것을 배웠다."],
];
for (const [t, b] of learned) { ch.push(H3(t)); ch.push(P(b)); }

// ===== 3부: 개발 계획서 =====
ch.push(H1("제3부. 방울토마토 스마트팜 개발 계획서 (RFP 3항)"));
ch.push(H2("3.1 개발 범위"));
ch.push(...table(["구분", "이번 과제 범위 (프로토타입)", "실 구축 시 확장"], [
  ["센서", "재현 가능한 온실 시뮬레이터 (seed 고정)", "Modbus RS-485 센서 드라이버로 교체"],
  ["제어", "6개 모듈 + 10분 주기 통합 루프", "PLC/릴레이 보드 출력, 수동 개입 기능"],
  ["데이터", "SQLite DB 13개 테이블, CSV/JSON 리포트", "PostgreSQL + TimescaleDB, 백업"],
  ["화면", "그림(PNG) 리포트", "웹 대시보드, 모바일 경보(푸시)"],
  ["수확", "적색 비율 기반 숙도 판정", "YOLO 등 객체 검출 + 수확 로봇 연동"],
], [1.4, 4.3, 4.3]));
ch.push(H2("3.2 개발 환경"));
ch.push(...table(["항목", "사용 도구", "용도"], [
  ["언어", "Python 3.13", "제어 로직, 시뮬레이터, DB 계층"],
  ["DB", "SQLite 3 (표준 SQL)", "센서·제어 이력 저장"],
  ["테스트", "pytest", "단위·통합 테스트 23건"],
  ["시각화", "matplotlib, Mermaid CLI", "결과 그래프, 시퀀스 다이어그램·ERD"],
  ["형상관리", "Git, GitHub", "소스·문서·산출물 버전 관리"],
  ["AI 도구", "Claude (생성형 AI)", "분석·설계·코드·문서 초안 생성 (프롬프트 기록 보관)"],
  ["문서", "docx(npm) 스크립트", "본 보고서 자동 생성"],
], [1.6, 3.4, 5]));
ch.push(H2("3.3 개발 일정 (WBS)"));
ch.push(P("실제 작업은 생성형 AI를 활용해 짧은 시간에 진행했지만, 아래는 같은 범위를 일반적인 학기 과제로 수행할 때의 계획이다."));
ch.push(...table(["주차", "작업", "산출물", "관련 프롬프트"], [
  ["1주", "RFP 분석, 요구사항 정의", "requirements.md", "P1"],
  ["2주", "아키텍처·모듈 설계, 목표값 정의", "config.py, 구성도", "P2"],
  ["3~4주", "센서 시뮬레이터, 광·환경·양액 제어기", "sensors.py, controllers/*", "P3"],
  ["5주", "수분·파종·수확 모듈, 통합 루프", "pollination.py, seeding.py, harvest.py, main.py", "P4~P5"],
  ["6주", "단위 테스트, 결과 검토 및 수정", "test_controllers.py, 이슈 #1", "P6~P8"],
  ["7주", "DB 설계·구현, 시퀀스 다이어그램", "db.py, schema.sql, ERD, SD 4종", "P11~P12"],
  ["8주", "DB 분석, 시각화, 보고서", "queries.sql, 그림, 본 보고서", "P9, P13~P14"],
], [1, 3.6, 3.8, 1.6], { center: [0, 3] }));
ch.push(H2("3.4 생육 단계별 제어 목표값"));
ch.push(...table(["생육 단계", "시작일", "주간 온도", "야간 온도", "습도", "EC (dS/m)", "pH", "DLI 목표"], [
  ["발아·육묘", "0일", "25~28℃", "20~22℃", "85~95%", "1.0~1.5", "5.8~6.2", "12"],
  ["정식·영양생장", "25일", "22~26℃", "16~18℃", "65~80%", "2.0~2.5", "5.5~6.5", "18"],
  ["개화·착과", "50일", "22~25℃", "15~18℃", "60~75%", "2.5~3.0", "5.5~6.5", "22"],
  ["과실 비대·수확", "70일", "21~25℃", "15~17℃", "60~75%", "2.5~3.0", "5.5~6.5", "22"],
], [1.8, 0.9, 1.1, 1.1, 1.1, 1.1, 1, 1], { center: [1, 2, 3, 4, 5, 6, 7] }));
ch.push(P("※ 시설 방울토마토 재배에서 일반적으로 쓰는 범위를 프로토타입용으로 단순화한 값이다. 실제 재배 시에는 품종과 지역 기준에 맞게 `config.py`만 수정하면 된다.", { run: { size: 17, color: "666666" } }));
ch.push(H2("3.5 실 구축 시 하드웨어 구성(안)"));
ch.push(...table(["구분", "장치", "수량(1베드)", "연결"], [
  ["센서", "온습도 센서, CO₂ 센서, PAR(광량자) 센서", "각 1~2", "RS-485 Modbus"],
  ["센서", "양액 EC·pH 센서", "각 1", "RS-485 Modbus"],
  ["센서", "RGB 카메라(과실 촬영), 벌통 출입 계수기", "1~2", "Wi-Fi / USB"],
  ["구동기", "난방기, 냉방기(냉풍기), 환기창 모터, 포그·제습기, CO₂ 발생기", "각 1", "릴레이 보드"],
  ["구동기", "LED 보광등, 양액 도징 펌프(A·B·산·알칼리·희석), 관수 밸브", "LED 다수 / 펌프 5", "릴레이 보드"],
  ["수분", "뒤영벌 벌통, 진동수분기", "1 / 1~2", "—"],
  ["제어기", "엣지 게이트웨이(소형 PC 또는 라즈베리파이 급)", "1", "LAN"],
], [1.2, 5, 1.8, 2]));
ch.push(H2("3.6 형상관리(GitHub) 계획"));
ch.push(B("**저장소**: `cherry-tomato-smartfarm` — 소스 코드뿐 아니라 요구사항, 다이어그램 원본, 테스트 로그, 프롬프트 기록까지 모두 저장한다."));
ch.push(B("**커밋 규칙**: Conventional Commits — `feat:` 기능, `fix:` 수정(이슈 번호 표기), `test:` 테스트, `docs:` 문서."));
ch.push(B("**브랜치 전략**: `main`(제출용, 태그) ← `develop`(통합) ← `feature/<기능명>`, `fix/<이슈번호>`. 1인 과제이므로 실제로는 main에 의미 단위로 커밋했다."));
ch.push(B("**버전 태그**: v1.0(첫 완성본), v1.1(DB·시퀀스 다이어그램 추가)."));
ch.push(B("**제외 대상**: `output/`(실행할 때마다 다시 생기는 결과), `__pycache__/` 등은 `.gitignore`로 제외하고, 보고서에 인용하는 결과는 `docs/results/`에 버전을 붙여 커밋한다."));
ch.push(H2("3.7 테스트 계획"));
ch.push(...table(["구분", "대상", "방법", "합격 기준"], [
  ["단위 테스트", "6개 제어 모듈", "경계값·히스테리시스·야간/주간 분기·빈 입력", "전 항목 통과"],
  ["회귀 테스트", "이슈 수정 부분", "수정 전에 실패하는 테스트를 먼저 작성", "수정 후 통과"],
  ["DB 테스트", "db.py", "스키마, 외래키, 상태변화만 기록, 시뮬레이션 저장 일치", "전 항목 통과"],
  ["시스템 테스트", "120일 시뮬레이션", "같은 seed로 수정 전/후 비교", "목표 범위 유지율·DLI·수확 수 확인"],
], [1.6, 2, 4, 2.4]));
ch.push(H2("3.8 위험 요소와 대응"));
ch.push(...table(["위험", "영향", "대응"], [
  ["센서 고장·이상값", "잘못된 제어(과난방 등)", "측정 범위 검사 후 제어 제외 + CRITICAL 경보 (NFR-02)"],
  ["통신 두절", "제어 정지", "게이트웨이에 마지막 안전 상태 유지, 경보 (향후)"],
  ["벌 활동 저하", "착과 불량", "진동수분기 자동 보조, 벌통 교체 경보 (FR-05)"],
  ["시뮬레이션과 실제의 차이", "수치 신뢰도 한계", "결과는 설계안 비교 용도로만 사용, 실측 후 목표값 보정"],
  ["AI 생성 코드 오류", "잘못된 동작", "모든 코드에 테스트 요구, 결과를 사람이 직접 검토 (P7, P13)"],
], [2.2, 2.4, 5.4]));

// ===== 4부: 상세 설계 =====
ch.push(H1("제4부. 상세 설계"));
ch.push(H2("4.1 모듈 구조"));
ch.push(...table(["파일", "역할", "손작업", "요구사항"], [
  ["smartfarm/config.py", "생육 단계별 목표값, 제어 주기 등 설정", "공통", "—"],
  ["smartfarm/sensors.py", "센서 시뮬레이터, 측정 범위 검사", "공통", "NFR-02, 03"],
  ["smartfarm/seeding.py", "128공 트레이 발아 추적, 발아 환경 감시", "① 씨 뿌리기", "FR-01"],
  ["controllers/light.py", "DLI 기반 LED 보광 (v0.2 자연광 예측)", "② 햇빛", "FR-02"],
  ["controllers/climate.py", "냉난방(히스테리시스)·환기·습도·CO₂", "③ 온도 유지", "FR-03"],
  ["controllers/nutrient.py", "EC/pH 도징, 주간 관수 스케줄", "④ 영양액", "FR-04"],
  ["controllers/pollination.py", "뒤영벌 활동 감시, 진동수분 보조", "⑤ 벌 수정", "FR-05"],
  ["smartfarm/harvest.py", "적색 비율 숙도 판정, 화방 순 수확 계획", "⑥ 손 수확", "FR-06"],
  ["smartfarm/db.py", "SQLite 저장 계층 (13개 테이블)", "공통", "FR-07, 08, NFR-05"],
  ["smartfarm/main.py", "10분 주기 통합 제어 루프, 리포트", "공통", "FR-07, 08, NFR-01"],
], [3, 4, 1.4, 1.6], { monoCols: [0] }));
ch.push(H2("4.2 핵심 제어 알고리즘"));
ch.push(H3("(1) LED 보광 — 남은 자연광 예측 (이슈 #1 수정 후)"));
ch.push(...codeBox(
`광주기 밖이면                                   → OFF
오늘 누적 DLI ≥ 목표                             → OFF
누적 DLI + (어제 자연광 DLI × 남은 일조 비율 × 0.8) ≥ 목표  → OFF   ← v0.2에서 추가
그 외                                            → ON (LED 250 µmol/m²/s를 누적에 더함)`));
ch.push(H3("(2) 냉난방 — 히스테리시스 0.5℃"));
ch.push(...codeBox(
`난방: 온도 < 하한 → ON,   온도 ≥ 하한 + 0.5 → OFF,  그 사이 → 이전 상태 유지
냉방: 온도 > 상한 → ON,   온도 ≤ 상한 − 0.5 → OFF,  그 사이 → 이전 상태 유지
환기: 습도 > 상한 또는 온도 > 상한 + 2  → ON   (히스테리시스 없음 → 이슈 #2)`));
ch.push(H3("(3) 숙도 판정"));
ch.push(...codeBox(
`적색 픽셀: R > 150 이고 R > 1.4·G 이고 R > 1.4·B
적색 비율 ≥ 0.8 → 완숙(수확) / ≥ 0.5 → 착색기 / ≥ 0.1 → 변색기 / 그 외 → 녹숙기
수확 대상은 화방 번호(아래쪽 = 먼저 달린 과실) 순으로 정렬`));

ch.push({ __section: "landscape" });
ch.push(H2("4.3 시퀀스 다이어그램"));
ch.push(P("시퀀스 다이어그램은 실제 코드(`main.py`)의 호출 순서를 그대로 따라 Mermaid로 작성했다(원본: `docs/diagrams/*.mmd`). `loop`는 반복, `alt`는 조건 분기, `opt`는 조건이 맞을 때만 실행되는 부분이다."));
ch.push(H3("SD-1. 10분 주기 통합 제어 루프"));
ch.push(P("하루 144회 반복되는 시스템의 중심 흐름이다. 센서값을 읽어 DB에 저장하고, 측정 범위를 벗어나면 경보를 남긴다. 이어서 환경·양액·광 제어기가 각각 판단한 결과를 구동기에 적용하고, 상태가 바뀐 구동기만 control_log에 기록한다. 하루가 끝나면 daily_summary에 일일 요약을 저장한다."));
ch.push(...img("docs/figures/sd1_control_loop.png", 960, "그림 4-1. SD-1 통합 제어 루프 시퀀스 다이어그램", 440));
ch.push(H3("SD-2. LED 보광 판단", true));
ch.push(P("이슈 #1을 수정한 v0.2 로직이다. 네 번째 분기(남은 자연광 예측)가 맑은 날 아침의 불필요한 점등을 막는다."));
ch.push(...img("docs/figures/sd2_led.png", 960, "그림 4-2. SD-2 LED 보광 판단 시퀀스 다이어그램", 500));
ch.push(H3("SD-3. 수분(벌 수정) 관리", true));
ch.push(P("개화가 시작되는 50일째부터 하루 1회 실행된다. 벌 활동 조건(15~30℃, 충분한 광)과 꽃당 방문 수를 확인해 진동수분기 가동 여부를 정하고, 방문 수가 1회 미만이면 벌통 교체 경보를 보낸다."));
ch.push(...img("docs/figures/sd3_pollination.png", 960, "그림 4-3. SD-3 수분 관리 시퀀스 다이어그램", 500));
ch.push(H3("SD-4. 숙도 판정 및 수확", true));
ch.push(P("70일째부터 하루 1회 카메라로 과실을 촬영해 숙도를 판정하고, 완숙 과실을 화방 순으로 정렬해 수확 작업을 지시한 뒤 fruit·harvest_log 테이블에 기록한다."));
ch.push(...img("docs/figures/sd4_harvest.png", 960, "그림 4-4. SD-4 숙도 판정 및 수확 시퀀스 다이어그램", 500));

// DB 설계
ch.push(H2("4.4 DB 설계"));
ch.push(H3("(1) 설계 방침"));
ch.push(B("**마스터와 이력 분리**: 잘 바뀌지 않는 정보(농장·구역·작기·생육단계·센서·구동기) 6개 테이블과, 시간에 따라 쌓이는 이력 7개 테이블로 나눴다."));
ch.push(B("**변화만 기록**: 구동기는 10분마다 상태를 저장하지 않고 ON↔OFF가 바뀔 때만 control_log에 저장한다."));
ch.push(B("**무결성**: 모든 이력은 외래키로 마스터에 연결하고 `PRAGMA foreign_keys = ON`으로 강제한다(테스트로 검증)."));
ch.push(B("**조회 성능**: 가장 많이 쌓이는 sensor_reading, control_log에 (장치ID, 시각) 복합 인덱스를 둔다."));
ch.push(B("**이식성**: 표준 SQL만 사용해 SQLite에서 PostgreSQL로 옮길 수 있게 했다(NFR-05)."));
ch.push(H3("(2) ERD", true));
ch.push(...img("docs/figures/erd.png", 960, "그림 4-5. 방울토마토 스마트팜 ERD (13개 테이블)", 560));
ch.push({ __section: "portrait" });
ch.push(H3("(3) 테이블 목록"));
ch.push(...table(["구분", "테이블", "설명", "주요 키", "120일 레코드 수"], [
  ["마스터", "farm", "농장", "PK farm_id", "1"],
  ["마스터", "zone", "재배 구역(베드)", "PK zone_id, FK farm_id", "1"],
  ["마스터", "stage_target", "생육 단계별 목표값", "PK stage_id, UK name", "4"],
  ["마스터", "crop_batch", "작기(파종~수확 1회)", "PK batch_id, FK zone_id, current_stage_id", "1"],
  ["마스터", "sensor", "센서 6종과 유효 측정 범위", "PK sensor_id, FK zone_id", "6"],
  ["마스터", "actuator", "구동기 12종", "PK actuator_id, FK zone_id", "12"],
  ["이력", "sensor_reading", "10분 간격 센서 측정값", "PK reading_id, FK sensor_id", "103,680"],
  ["이력", "control_log", "구동기 ON/OFF 변경 이력", "PK log_id, FK actuator_id", "32,532"],
  ["이력", "alert", "경보(INFO/WARN/CRITICAL)", "PK alert_id, FK zone_id", "4"],
  ["이력", "pollination_log", "일별 개화·벌 방문·수분", "PK (batch_id, date)", "70"],
  ["이력", "fruit", "수확된 과실별 숙도·착과일", "PK fruit_id, FK batch_id", "685"],
  ["이력", "harvest_log", "일별 수확 수량·추정 중량", "PK harvest_id, FK batch_id", "33"],
  ["이력", "daily_summary", "일별 환경 요약", "PK (batch_id, date)", "120"],
], [1, 2, 2.8, 3, 1.4], { monoCols: [1], center: [0, 4], zebra: true }));
ch.push(H3("(4) 테이블 정의서"));
const tdefs = {
  "crop_batch": [["batch_id", "INTEGER", "PK", "작기 번호"], ["zone_id", "INTEGER", "FK→zone", "재배 구역"], ["variety", "TEXT", "NN", "품종"], ["sow_date", "TEXT", "NN", "파종일 YYYY-MM-DD"], ["tray_cells", "INTEGER", "", "트레이 공 수(128)"], ["germination_rate", "REAL", "", "발아율"], ["current_stage_id", "INTEGER", "FK→stage_target", "현재 생육 단계"]],
  "sensor_reading": [["reading_id", "INTEGER", "PK", "일련번호"], ["sensor_id", "INTEGER", "FK→sensor", "측정 센서"], ["ts", "TEXT", "NN, IDX", "측정 시각 (YYYY-MM-DD HH:MM)"], ["value", "REAL", "NN", "측정값"], ["is_valid", "INTEGER", "NN", "측정 범위 검사 결과 1/0 (NFR-02)"]],
  "control_log": [["log_id", "INTEGER", "PK", "일련번호"], ["actuator_id", "INTEGER", "FK→actuator", "구동기"], ["ts", "TEXT", "NN, IDX", "상태 변경 시각"], ["state", "INTEGER", "NN", "1=ON, 0=OFF"], ["reason", "TEXT", "", "판단 근거(생육 단계 등)"]],
  "alert": [["alert_id", "INTEGER", "PK", "일련번호"], ["zone_id", "INTEGER", "FK→zone", "발생 구역"], ["ts", "TEXT", "NN", "발생 시각"], ["level", "TEXT", "NN", "INFO/WARN/CRITICAL"], ["message", "TEXT", "NN", "경보 내용"], ["acknowledged", "INTEGER", "NN", "관리자 확인 여부"]],
  "pollination_log": [["batch_id", "INTEGER", "PK, FK→crop_batch", "작기"], ["date", "TEXT", "PK", "날짜"], ["new_flowers", "INTEGER", "", "신규 개화 수"], ["bee_visits", "REAL", "", "꽃당 평균 벌 방문 수"], ["vibration", "INTEGER", "", "진동수분기 가동 여부"], ["pollinated", "INTEGER", "", "수분된 꽃 수"]],
  "fruit": [["fruit_id", "TEXT", "PK", "과실 ID"], ["batch_id", "INTEGER", "FK→crop_batch", "작기"], ["truss_no", "INTEGER", "", "화방 번호"], ["set_date", "TEXT", "", "착과일"], ["red_ratio", "REAL", "", "적색 비율"], ["ripeness", "TEXT", "", "숙도 단계"], ["harvested_at", "TEXT", "", "수확일"]],
  "daily_summary": [["batch_id", "INTEGER", "PK, FK→crop_batch", "작기"], ["date", "TEXT", "PK", "날짜"], ["stage_id", "INTEGER", "FK→stage_target", "생육 단계"], ["avg_temp", "REAL", "", "일평균 온도"], ["temp_in_range_pct", "REAL", "", "목표 범위(±1℃) 유지율 %"], ["dli", "REAL", "", "일적산광량"], ["led_hours", "REAL", "", "LED 점등 시간"], ["ec / ph", "REAL", "", "일 마지막 양액 EC·pH"]],
};
for (const [t, rows] of Object.entries(tdefs)) {
  ch.push(label(`■ ${t}`));
  ch.push(...table(["컬럼", "타입", "제약", "설명"], rows, [2.4, 1.4, 2.4, 3.8], { monoCols: [0] }));
}
ch.push(P("나머지 마스터 테이블(farm, zone, stage_target, sensor, actuator)과 harvest_log의 전체 정의는 부록 C의 `schema.sql`에 있다."));
ch.push(H3("(5) '변화만 기록' 설계의 효과"));
ch.push(...table(["저장 방식", "control_log 레코드 수 (120일)", "비고"], [
  ["10분마다 12개 구동기 상태 모두 저장", "207,360 (= 17,280회 × 12)", "단순하지만 대부분 같은 값의 반복"],
  ["상태가 바뀔 때만 저장 (채택)", "32,532", "약 84% 감소, 그 시점의 상태는 직전 기록으로 복원 가능"],
], [4, 3, 3]));

// ===== 5부: 개발 완료 보고서 =====
ch.push(H1("제5부. 개발 완료 보고서"));
ch.push(H2("5.1 요구사항 충족 현황"));
ch.push(...table(["ID", "구현 파일", "검증 테스트", "결과"], [
  ["FR-01", "seeding.py", "test_germination_window", "충족 — 발아율 91.4%"],
  ["FR-02", "light.py", "test_led_on_when_dark…, test_led_off_when_dli_reached, test_led_not_wasted_on_sunny_morning", "충족 — 평균 DLI 21.4"],
  ["FR-03", "climate.py", "test_heater_on_when_cold_and_hysteresis, test_cooler_and_vent_when_hot, test_night_uses_night_target", "부분 충족 — 유지율 78.6% (육묘기 낮음, 이슈 #3)"],
  ["FR-04", "nutrient.py", "test_nutrient_dosing, test_irrigation_schedule_daytime_only", "충족"],
  ["FR-05", "pollination.py", "test_vibration_assist_when_bees_inactive, test_bee_hive_alert", "충족 — 수분 1,609화, 진동 보조 15일"],
  ["FR-06", "harvest.py", "test_ripeness_classification, test_harvest_plan_sorted_by_truss", "충족 — 수확 685과"],
  ["FR-07", "db.py, main.py", "test_schema_has_13_tables, test_simulation_persists_to_db", "충족 — 13개 테이블 저장"],
  ["FR-08", "main.py, db.py", "test_invalid_reading_flagged", "충족 — 경보 4건 기록"],
  ["NFR-01~05", "config.py, sensors.py, db.py", "test_sensor_range_check, test_foreign_key_enforced 등", "충족 (NFR-04: 23건 통과)"],
], [1.1, 1.9, 4.6, 2.4], { center: [0] }));
ch.push(H2("5.2 120일 재배 시뮬레이션 결과"));
ch.push(...table(["지표", "v0.1 (90일)", "v0.2 / v1.1 (120일)", "설명"], [
  ["발아율", `${sum1.germination_rate}%`, `${sum2.germination_rate}%`, "128공 트레이 기준"],
  ["온도 목표 범위(±1℃) 유지율", `${sum1.avg_temp_in_range_pct}%`, `${sum2.avg_temp_in_range_pct}%`, "10분 단위 측정 중 범위 내 비율"],
  ["평균 DLI (mol/m²/일)", `${sum1.avg_dli}`, `${sum2.avg_dli}`, "목표 12~22"],
  ["LED 점등 시간", `${sum1.total_led_hours} h`, `${sum2.total_led_hours} h`, "90일 같은 조건 비교 시 327.6 → 242.6h"],
  ["수분된 꽃 수", `${sum1.total_pollinated}`, `${sum2.total_pollinated}`, "50일째 개화 시작"],
  ["진동수분 보조 일수", `${sum1.vibration_days}일`, `${sum2.vibration_days}일`, "벌 활동 부족한 날"],
  ["수확 과실 수", `${sum1.total_harvested}과`, `${sum2.total_harvested}과`, "약 10.3 kg (1과 15 g 추정)"],
  ["경보", `${sum1.alerts}건`, `${sum2.alerts}건`, "야간 전환 시점 고온 경보"],
], [3, 1.8, 2, 3.2], { center: [1, 2] }));
ch.push(P("※ v0.1은 90일, v0.2부터는 수확기 관찰을 위해 120일로 실행했으므로 수분·수확 수는 기간 차이가 크다. LED 절감 효과는 같은 90일·같은 seed로 따로 비교한 값이다.", { run: { size: 17, color: "666666" } }));
ch.push(...img("docs/figures/fig_temp.png", 600, "그림 5-1. 일별 온도 목표 범위 유지율 (점선: 생육 단계 전환일 25·50·70일)"));
ch.push(...img("docs/figures/fig_light.png", 600, "그림 5-2. 일별 DLI와 LED 점등 시간"));
ch.push(...img("docs/figures/fig_harvest.png", 600, "그림 5-3. 누적 수분 꽃 수와 수확 과실 수"));
ch.push(H2("5.3 DB 저장 및 분석 결과"));
ch.push(P("`python -m smartfarm.main --days 120 --db output/smartfarm.db` 실행 결과 약 9 MB의 DB가 생성되었고, `docs/db/queries.sql`의 질의로 다음을 분석했다."));
ch.push(label("Q2. 생육 단계별 환경 관리 결과"));
ch.push(...table(["생육 단계", "일수", "온도 유지율(%)", "평균 DLI", "LED 시간(h)"], [
  ["발아·육묘", "25", "44.6", "18.9", "3.7"], ["정식·영양생장", "25", "78.9", "21.7", "80.8"],
  ["개화·착과", "20", "89.2", "22.2", "79.4"], ["과실 비대·수확", "50", "91.3", "22.2", "194.6"],
], [3, 1.2, 2, 1.8, 2], { center: [1, 2, 3, 4] }));
ch.push(label("Q3. 구동기별 ON 전환 횟수 (상위)"));
ch.push(...table(["구동기", "vent", "co2", "dose_acid", "heater", "dilute", "cooler", "led"], [
  ["ON 횟수", "6,670", "3,940", "1,723", "1,642", "861", "839", "583"],
], [1.6, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2], { center: [1, 2, 3, 4, 5, 6, 7] }));
ch.push(label("Q4. 주차별 수확량"));
ch.push(...table(["주차(2026)", "39주", "40주", "41주", "42주", "43주", "44주"], [
  ["수확 과실 수", "10", "122", "144", "166", "170", "73"], ["추정 중량(kg)", "0.15", "1.83", "2.16", "2.49", "2.55", "1.09"], ["착과 후 수확까지(일)", "37.2", "38.8", "40.0", "39.6", "39.8", "40.5"],
], [2.2, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3], { center: [1, 2, 3, 4, 5, 6] }));
ch.push(P("44주는 시뮬레이션이 120일째에 끝나 일부 기간만 포함된다. 착과 후 수확까지 약 37~40일로, 방울토마토의 일반적인 과실 성숙 기간과 비슷한 범위에서 움직였다."));
ch.push(H2("5.4 테스트 결과"));
ch.push(...table(["시점", "테스트 수", "결과", "로그 파일"], [
  ["v0.1 (P6)", "16", "16 passed", "docs/results/test_v0.1.txt"],
  ["이슈 #1 재현 (P7)", "17", "1 failed, 16 passed (의도된 실패)", "docs/results/test_issue1_fail.txt"],
  ["v0.2 수정 후 (P8)", "17", "17 passed", "docs/results/test_v0.2.txt"],
  ["DB 추가 직후 (P11)", "23", "1 failed, 22 passed (테스트 가정 오류)", "docs/results/test_db_fail_v1.1.txt"],
  ["v1.1 최종", "23", "23 passed", "docs/results/test_v1.1.txt"],
], [2.4, 1.2, 3.2, 3.2], { center: [1], monoCols: [3] }));
ch.push(H2("5.5 이슈 관리 및 개선 과정"));
ch.push(...table(["#", "제목", "발견 경로", "상태", "조치"], [
  ["1", "맑은 날 아침 LED 과다 점등", "P7 CSV 검토", "해결 v0.2", "남은 자연광 예측 점등, 90일 LED 327.6h → 242.6h (−26%)"],
  ["2", "환기창 ON/OFF 채터링 (6,670회)", "P13 DB 질의 Q3", "열림", "환기에도 히스테리시스·최소 유지시간(10분) 적용 예정"],
  ["3", "육묘기 온도 유지율 44.6%", "P13 DB 질의 Q2", "열림", "육묘는 가온 매트를 쓰는 별도 육묘상 제어로 분리 예정"],
  ["4", "DB 테스트 75일 기준 수확 0건 실패", "P11 pytest", "해결 v1.1", "테스트 기간 100일 + COALESCE"],
], [0.5, 3, 1.8, 1.3, 3.4], { center: [0, 3] }));
ch.push(label("이슈 #1 처리 과정 (문제 발견 → 재현 → 수정 → 검증)"));
ch.push(N("`daily_report.csv`에서 육묘기 DLI가 목표 12보다 높은데도 LED가 하루 3시간 이상 켜지는 것을 발견 (P7).", "num1"));
ch.push(N("원인: LED가 '지금까지 누적'만 보고 판단해서, 아침에는 아직 해가 덜 들어 항상 부족하다고 판단.", "num1"));
ch.push(N("재현 테스트 `test_led_not_wasted_on_sunny_morning` 추가 → 1 failed.", "num1"));
ch.push(N("어제 자연광으로 오늘 남은 자연광을 예측(20% 여유)하도록 수정 → 17 passed, LED 26% 절감 (P8, 커밋 70a51d9).", "num1"));
ch.push(H2("5.6 한계 및 향후 계획"));
ch.push(B("시뮬레이터는 단순 모델이므로 수치는 설계 비교용이다. 실제 온실 데이터로 모델과 목표값을 보정해야 한다."));
ch.push(B("이슈 #2(환기 채터링), #3(육묘기 온도)을 v1.2에서 처리한다."));
ch.push(B("숙도 판정은 픽셀 색상 규칙만 사용했다. 실제 환경에서는 객체 검출(YOLO 등)로 과실 영역을 먼저 찾아야 한다."));
ch.push(B("웹 대시보드와 모바일 경보, PostgreSQL 이전을 다음 단계로 계획한다."));

// ===== 6부: 산출물 관리 =====
ch.push(H1("제6부. 산출물 관리 (중간 산출물 목록 · GitHub)"));
ch.push(P("과제 진행 중 생성된 모든 중간 산출물을 아래와 같이 정리했다. 모든 파일은 Git 저장소에 커밋되어 있으며, 어느 프롬프트(P)에서 생성되었고 어느 커밋에 포함되었는지 추적할 수 있다."));
ch.push(H2("6.1 중간 산출물 목록"));
const arts = [
  ["요구 분석", "README.md", "프로젝트 소개, 손농사-모듈 대응표", "P1", "51635da"],
  ["요구 분석", "docs/requirements.md", "요구사항 정의서 (FR 8, NFR 5)", "P1, P11", "51635da"],
  ["설계", "smartfarm/config.py", "생육 단계별 목표값", "P2", "51635da"],
  ["구현", "smartfarm/sensors.py", "센서 시뮬레이터, 범위 검사", "P3", "73d6c3c"],
  ["구현", "smartfarm/controllers/light.py", "LED 보광 제어 (v0.1→v0.2)", "P3, P8", "73d6c3c, 70a51d9"],
  ["구현", "smartfarm/controllers/climate.py", "온습도·CO₂ 제어", "P3", "73d6c3c"],
  ["구현", "smartfarm/controllers/nutrient.py", "양액 제어", "P3", "73d6c3c"],
  ["구현", "smartfarm/controllers/pollination.py", "수분 관리", "P4", "4318899"],
  ["구현", "smartfarm/seeding.py, harvest.py", "파종·수확 모듈", "P5", "ad5aef4"],
  ["구현", "smartfarm/main.py", "통합 제어 루프 (v1.1 DB 연동)", "P5, P11", "ad5aef4, 4a5e8c9"],
  ["구현", "smartfarm/db.py", "DB 저장 계층", "P11", "4a5e8c9"],
  ["테스트", "tests/test_controllers.py", "제어 모듈 테스트 17건", "P6, P7", "6f8602b, 70a51d9"],
  ["테스트", "tests/test_db.py", "DB 테스트 6건", "P11", "4f1dafb"],
  ["실행 결과", "docs/results/summary_v0.1.json", "v0.1 90일 결과 요약", "P5", "ad5aef4"],
  ["실행 결과", "docs/results/summary_v0.2.json, run_v0.2_120days.txt", "v0.2 120일 결과", "P8", "70a51d9"],
  ["실행 결과", "docs/results/daily_report_v0.2.csv", "120일 일별 리포트", "P8", "70a51d9"],
  ["테스트 로그", "docs/results/test_v0.1.txt", "16 passed", "P6", "6f8602b"],
  ["테스트 로그", "docs/results/test_issue1_fail.txt", "이슈 #1 재현 (1 failed)", "P7", "70a51d9"],
  ["테스트 로그", "docs/results/test_v0.2.txt", "17 passed", "P8", "70a51d9"],
  ["테스트 로그", "docs/results/test_db_fail_v1.1.txt", "DB 테스트 실패 (1 failed)", "P11", "4f1dafb"],
  ["테스트 로그", "docs/results/test_v1.1.txt", "23 passed", "P11", "4f1dafb"],
  ["DB", "docs/db/schema.sql", "DDL (13개 테이블, 인덱스)", "P11", "4a5e8c9"],
  ["DB", "docs/db/queries.sql", "분석 SQL 6종", "P13", "7926b08"],
  ["DB", "docs/db/query_results_v1.1.txt, db_rows_v1.1.txt", "질의 결과, 테이블별 건수", "P13", "7926b08"],
  ["다이어그램", "docs/diagrams/sd1~sd4_*.mmd, erd.mmd", "Mermaid 원본 5개", "P12", "f3a28af"],
  ["다이어그램", "docs/figures/sd1~sd4_*.png, erd.png", "시퀀스 다이어그램 4, ERD", "P12", "f3a28af"],
  ["시각화", "tools/make_charts.py", "그래프 생성 스크립트", "P9", "e83ae27"],
  ["시각화", "docs/figures/fig_*.png", "구성도, 온도, 광, 수확 그래프", "P9", "e83ae27"],
  ["관리", "docs/ISSUES.md", "이슈 관리 대장", "P7, P13", "7926b08"],
  ["관리", "CHANGELOG.md", "버전별 변경 이력", "P10, P11", "e83ae27, bc5f96d"],
  ["관리", "prompts/PROMPT_LOG.md", "프롬프트 스크립트 P0~P14", "P0~P14", "e83ae27, bc5f96d"],
  ["보고서", "tools/build_report.js", "본 보고서 생성 스크립트", "P14", "v1.1 이후 커밋"],
  ["보고서", "방울토마토_스마트팜_시스템구축보고서.docx", "최종 보고서 (본 문서)", "P14", "—"],
];
ch.push(...table(["구분", "파일 경로", "내용", "생성 단계", "커밋"], arts.map((a) => a), [1.3, 3.7, 2.6, 1.1, 1.5], { monoCols: [1], zebra: true }));
ch.push(H2("6.2 Git 커밋 이력"));
const commits = [
  ["51635da", "docs: RFP 분석 기반 요구사항 정의서 및 프로젝트 구조 생성", "P1~P2"],
  ["73d6c3c", "feat: 센서 시뮬레이터 및 광·환경·양액 제어기 구현", "P3"],
  ["4318899", "feat: 뒤영벌 활동 감시 + 진동수분 보조 모듈 (FR-05)", "P4"],
  ["ad5aef4", "feat: 파종·수확 모듈 및 통합 제어 루프 v0.1", "P5"],
  ["6f8602b", "test: 6개 모듈 단위 테스트 16건 추가 (16 passed)", "P6"],
  ["70a51d9", "fix(light): 맑은 날 아침 LED 과다 점등 수정 (#1)", "P7~P8"],
  ["e83ae27", "docs: 보고서용 그림·프롬프트 기록·CHANGELOG 추가  [tag v1.0]", "P9~P10"],
  ["4a5e8c9", "feat(db): SQLite 저장 계층 13개 테이블 + main --db 옵션 (FR-07)", "P11"],
  ["4f1dafb", "test(db): DB 테스트 6건 추가, 수확 0건 실패 수정 (23 passed)", "P11"],
  ["f3a28af", "docs: 시퀀스 다이어그램 4종 + ERD (Mermaid 원본/PNG)", "P12"],
  ["7926b08", "docs(db): 분석 SQL 6종과 결과, 이슈 #2·#3 등록", "P13"],
  ["bc5f96d", "docs: 프롬프트 기록 P11~P14, CHANGELOG·README v1.1  [tag v1.1]", "P14"],
];
ch.push(...table(["커밋", "메시지", "프롬프트"], commits, [1.4, 7.2, 1.4], { monoCols: [0], center: [2] }));
ch.push(H2("6.3 GitHub 업로드 방법"));
ch.push(P("함께 제출한 `cherry-tomato-smartfarm.zip`에는 위 커밋 이력(.git)이 그대로 들어 있다. GitHub에서 빈 저장소(README 없이)를 만든 뒤 아래 명령을 실행하면 이력과 태그가 모두 올라간다."));
ch.push(...codeBox(
`# 1) 압축 해제 후 폴더로 이동
cd cherry-tomato-smartfarm

# 2) GitHub 원격 저장소 연결 (<아이디>를 본인 계정으로)
git remote add origin https://github.com/<아이디>/cherry-tomato-smartfarm.git
git branch -M main

# 3) 커밋 이력과 태그(v1.0, v1.1) 업로드
git push -u origin main
git push origin --tags

# 4) 이후 작업 예: 이슈 #2 수정 브랜치
git checkout -b fix/2-vent-chattering
# ... 수정, 테스트 ...
git commit -am "fix(climate): 환기창 히스테리시스 적용 (#2)"
git push -u origin fix/2-vent-chattering   # → GitHub에서 Pull Request 생성`));
ch.push(H2("6.4 저장소 폴더 구조"));
ch.push(...codeBox(
`cherry-tomato-smartfarm/
├── smartfarm/                소스 코드
│   ├── config.py             생육 단계별 목표값
│   ├── sensors.py            센서 시뮬레이터
│   ├── seeding.py            ① 파종
│   ├── controllers/          ② 광  ③ 환경  ④ 양액  ⑤ 수분
│   ├── harvest.py            ⑥ 수확
│   ├── db.py                 DB 저장 계층
│   └── main.py               통합 제어 루프
├── tests/                    pytest 테스트 23건
├── docs/
│   ├── requirements.md       요구사항 정의서
│   ├── ISSUES.md             이슈 관리 대장
│   ├── db/                   schema.sql, queries.sql, 질의 결과
│   ├── diagrams/             시퀀스 다이어그램·ERD 원본 (.mmd)
│   ├── figures/              보고서용 그림 (.png)
│   └── results/              버전별 실행 결과·테스트 로그
├── prompts/PROMPT_LOG.md     프롬프트 스크립트 P0~P14
├── tools/                    그림·보고서 생성 스크립트
├── CHANGELOG.md
└── README.md`));
ch.push(H2("6.5 실행 방법"));
ch.push(...codeBox(
`python -m smartfarm.main --days 120 --db output/smartfarm.db   # 시뮬레이션 + DB 저장
python -m pytest -v                                             # 테스트 23건
python tools/make_charts.py                                     # 그래프 재생성
mmdc -i docs/diagrams/sd1_control_loop.mmd -o sd1.png           # 다이어그램 재생성
node tools/build_report.js                                      # 보고서 재생성`));

// ===== 부록 =====
ch.push(H1("부록 A. 소스 코드 전문"));
ch.push(P("v1.1 태그 기준 소스 코드이다. (GitHub 저장소에서 같은 내용을 확인할 수 있다.)"));
const srcs = ["smartfarm/config.py", "smartfarm/sensors.py", "smartfarm/seeding.py", "smartfarm/controllers/__init__.py", "smartfarm/controllers/light.py", "smartfarm/controllers/climate.py", "smartfarm/controllers/nutrient.py", "smartfarm/controllers/pollination.py", "smartfarm/harvest.py", "smartfarm/db.py", "smartfarm/main.py", "tests/test_controllers.py", "tests/test_db.py"];
for (const s of srcs) { ch.push(H3(s)); ch.push(...codeBox(rd(s))); }
ch.push(H1("부록 B. 테스트·실행 로그"));
for (const s of ["docs/results/test_v1.1.txt", "docs/results/test_issue1_fail.txt", "docs/results/test_db_fail_v1.1.txt", "docs/results/run_v0.2_120days.txt"]) { ch.push(H3(s)); ch.push(...codeBox(rd(s))); }
ch.push(H1("부록 C. DB 스키마와 분석 SQL"));
ch.push(H3("docs/db/schema.sql")); ch.push(...codeBox(rd("docs/db/schema.sql")));
ch.push(H3("docs/db/queries.sql")); ch.push(...codeBox(rd("docs/db/queries.sql")));
ch.push(H3("docs/db/query_results_v1.1.txt")); ch.push(...codeBox(rd("docs/db/query_results_v1.1.txt")));
ch.push(H1("부록 D. 다이어그램 원본 (Mermaid)"));
for (const s of ["sd1_control_loop", "sd2_led", "sd3_pollination", "sd4_harvest", "erd"]) { ch.push(H3(`docs/diagrams/${s}.mmd`)); ch.push(...codeBox(rd(`docs/diagrams/${s}.mmd`))); }

// ---------- 문서 ----------
const hdr = () => ({ default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "B7C4BC", space: 4 } }, children: [run("방울토마토 스마트팜 시스템 구축 보고서 v1.1", { size: 16, color: "6B8F78" })] })] }) });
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
  creator: "student", title: "방울토마토 스마트팜 시스템 구축 보고서",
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
    { reference: "num1", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1)", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 300 } } } }] },
  ] },
  sections: sections,
});
const out = path.join(ROOT, "방울토마토_스마트팜_시스템구축보고서.docx");
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(out, b); console.log("saved", out, b.length); });

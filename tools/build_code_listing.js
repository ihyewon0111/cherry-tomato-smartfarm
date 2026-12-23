// 소스 코드 모음 문서 생성 — 제출용 (관제 웹 v2.0 + 실제 장비용 코드 v3.0)
// 실행: node tools/build_code_listing.js → 방울토마토_스마트팜_소스코드.docx
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType,
  HeadingLevel, WidthType, ShadingType, BorderStyle, PageBreak, Header, Footer,
  PageNumber, ExternalHyperlink,
} = require("docx");

const ROOT = path.resolve(__dirname, "..");
const FONT = "맑은 고딕";
const MONO = { ascii: "Consolas", hAnsi: "Consolas", eastAsia: "맑은 고딕", cs: "Consolas" };
const W = 9638;
const GRAY = "D9D9D9";
const GH = "https://github.com/ihyewon0111/cherry-tomato-smartfarm";
const CODE_URL = GH + "/tree/hardware-v3";

const FILES = [
  ["관제 웹", "web/manage.py", "웹 관리 명령(서버 실행, 계정 만들기)"],
  ["관제 웹", "web/farmweb/settings.py", "웹 설정: DB 두 개(웹용·스마트팜용), GA4 측정 ID"],
  ["관제 웹", "web/farmweb/routers.py", "스마트팜 기록은 스마트팜 DB로, 계정·세션은 웹 DB로 나눔"],
  ["관제 웹", "web/farmweb/urls.py", "주소 연결: 관제 화면, API, 관리자 사이트"],
  ["관제 웹", "web/farmweb/wsgi.py", "운영 서버용 진입점"],
  ["관제 웹", "web/monitor/apps.py", "관제 앱 등록"],
  ["관제 웹", "web/monitor/context.py", "모든 화면에 GA4 측정 ID 전달"],
  ["관제 웹", "web/monitor/models.py", "스마트팜 DB 13개 표를 Django 모델로 연결"],
  ["관제 웹", "web/monitor/admin.py", "관리자 사이트: 목표값 수정, 경보 확인, 기록은 보기만"],
  ["관제 웹", "web/monitor/views.py", "관제 화면과 상태·추이·경보 확인 API"],
  ["관제 웹", "web/monitor/urls.py", "관제 앱 주소"],
  ["관제 웹", "web/monitor/templates/monitor/dashboard.html", "관제 화면 틀과 GA4 코드"],
  ["관제 웹", "web/monitor/static/monitor/dashboard.js", "5초마다 갱신, 그래프 그리기, GA4 이벤트"],
  ["관제 웹", "web/monitor/static/monitor/dashboard.css", "관제 화면 모양"],
  ["관제 웹", "web/live.py", "실시간 실행기: 장비 없이 10분 주기를 몇 초마다 실행"],
  ["관제 웹", "requirements-web.txt", "관제 웹에 필요한 파이썬 패키지"],
  ["장치 계층", "smartfarm/hw/__init__.py", "장치 계층 묶음 소개"],
  ["장치 계층", "smartfarm/hw/base.py", "센서·릴레이·카메라·벌통 장치의 공통 약속(추상 클래스)"],
  ["장치 계층", "smartfarm/hw/modbus_sensors.py", "RS-485/Modbus 센서 읽기, 실패 시 재시도와 이상값 처리"],
  ["장치 계층", "smartfarm/hw/relay.py", "라즈베리파이 GPIO 릴레이로 장치 켜고 끄기"],
  ["장치 계층", "smartfarm/hw/camera.py", "카메라 사진에서 색(HSV)으로 익은 열매 찾기"],
  ["장치 계층", "smartfarm/hw/hive.py", "벌통 출입 센서로 벌 방문 수 세기"],
  ["장치 계층", "smartfarm/hw/mock.py", "장비 없이 시험하기 위한 가짜 장치"],
  ["안전장치", "smartfarm/safety.py", "동시 동작 금지, 최소 켜짐/꺼짐 시간, 펌프 하루 한도, 센서 이상·비상 정지"],
  ["제어 서비스", "smartfarm/service.py", "10분마다 측정→판단→안전 확인→실행→기록, 24시간 운전"],
  ["설정·배포", "config/farm.example.toml", "센서 주소, 릴레이 핀 번호, 안전 한도 등 현장 설정 예시"],
  ["설정·배포", "deploy/smartfarm.service", "라즈베리파이에서 자동 실행·재시작하는 systemd 설정"],
  ["설정·배포", "requirements-hw.txt", "실제 장비에 필요한 파이썬 패키지 목록"],
  ["시험", "tests/test_hw.py", "장치 계층 시험 12개 (실제 Modbus 통신 포함)"],
  ["시험", "tests/test_safety.py", "안전장치 시험 7개"],
  ["시험", "tests/test_service.py", "제어 서비스 시험 8개"],
  ["시험", "tests/test_web.py", "관제 웹 시험 7개 (로그인, API, 관리자 목표값 수정 반영)"],
];

const run = (t, o = {}) => new TextRun({ text: t, font: FONT, color: "000000", ...o });
const link = (u, size = 18) => new ExternalHyperlink({ link: u, children: [run(u, { underline: {}, size })] });
const P = (t, o = {}) => new Paragraph({ spacing: { after: 120, line: 300 }, children: [run(t, o)] });
const bd = { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6" };
const borders = { top: bd, bottom: bd, left: bd, right: bd };
const cell = (t, w, o = {}) => new TableCell({
  width: { size: w, type: WidthType.DXA }, borders,
  shading: o.fill ? { fill: o.fill, type: ShadingType.CLEAR, color: "auto" } : undefined,
  margins: { top: 50, bottom: 50, left: 90, right: 90 },
  children: [new Paragraph({ alignment: o.align, spacing: { after: 0 }, children: [run(t, { size: o.size || 17, bold: o.bold, font: o.mono ? MONO : FONT })] })],
});

const ch = [];
// 표지
ch.push(new Paragraph({ spacing: { before: 2400 }, alignment: AlignmentType.CENTER, children: [run("SOURCE CODE", { size: 22, bold: true, characterSpacing: 40 })] }));
ch.push(new Paragraph({ spacing: { before: 300, after: 200 }, alignment: AlignmentType.CENTER, children: [run("방울토마토 스마트팜", { size: 56, bold: true })] }));
ch.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [run("소스 코드", { size: 44, bold: true })] }));
ch.push(new Paragraph({ spacing: { before: 300, after: 1400 }, alignment: AlignmentType.CENTER, border: { top: { style: BorderStyle.SINGLE, size: 8, color: "000000", space: 12 } }, children: [run("관제 웹(대시보드)과 실제 장비 제어 코드", { size: 24 })] }));
const cover = [["과목명", "데이터 기획 및 분석"], ["담당 교수", "서만석 교수님"], ["학과 / 학번", "빅데이터과 / 2402205"], ["성명", "이혜원"], ["제출일", "2026년 12월 24일"]];
ch.push(new Table({ width: { size: 6000, type: WidthType.DXA }, columnWidths: [1800, 4200], alignment: AlignmentType.CENTER,
  rows: cover.map(([a, b]) => new TableRow({ children: [cell(a, 1800, { fill: GRAY, bold: true, align: AlignmentType.CENTER, size: 20 }), cell(b, 4200, { size: 20 })] })) }));
ch.push(new Paragraph({ spacing: { before: 600 }, alignment: AlignmentType.CENTER, children: [run("GitHub", { bold: true, size: 20 })] }));
ch.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [link(CODE_URL, 20)] }));
ch.push(new Paragraph({ children: [new PageBreak()] }));

// 안내 + 파일 목록
let total = 0;
const rows = FILES.map(([g, f, d]) => {
  const n = fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\n$/, "").split("\n").length;
  total += n;
  return [g, f, String(n), d];
});
ch.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run("코드 구성")] }));
ch.push(P("이 문서는 「실제 구현 보고서」에서 설명한 코드의 원문이다. 앞 보고서(「시스템 구축 보고서」) 이후 새로 작성한 관제 웹(대시보드)과 실제 장비 제어 코드, 파일 " + FILES.length + "개, 총 " + total.toLocaleString() + "줄을 담았다. 앞 보고서에서 만든 판단 코드(controllers 등)는 고치지 않고 그대로 사용하므로 넣지 않았다. 그래프 라이브러리(Chart.js)도 다른 사람이 만든 공개 코드이므로 넣지 않았다. 전체 코드는 아래 GitHub 링크에서 볼 수 있다."));
ch.push(new Paragraph({ spacing: { after: 200 }, children: [run("전체 코드: ", { bold: true, size: 18 }), link(CODE_URL)] }));
const ws = [1300, 3100, 700, W - 5100];
ch.push(new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: ws, rows: [
  new TableRow({ tableHeader: true, children: ["구분", "파일", "줄 수", "하는 일"].map((h, i) => cell(h, ws[i], { fill: GRAY, bold: true, align: AlignmentType.CENTER })) }),
  ...rows.map((r) => new TableRow({ children: r.map((c, i) => cell(c, ws[i], { mono: i === 1, size: i === 1 ? 16 : 17, align: i === 2 ? AlignmentType.CENTER : undefined })) })),
] }));
ch.push(new Paragraph({ spacing: { before: 200 }, children: [run("실행 방법: 저장소를 내려받은 뒤 pip install -r requirements-hw.txt -r requirements-web.txt 로 패키지를 설치하고 python -m pytest -q를 실행하면 자동 시험 57개가 돈다. 관제 화면은 python web/manage.py migrate, python web/manage.py createsuperuser 로 관리자 계정을 만든 뒤, python web/live.py 와 python web/manage.py runserver 를 각각 실행하고 브라우저에서 http://127.0.0.1:8000 을 연다 (자세한 순서는 docs/WEB_GUIDE.md).", { size: 18 })] }));

// 파일별 원문
const NUMW = 4;
FILES.forEach(([g, f, d], idx) => {
  const lines = fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\n$/, "").split("\n");
  ch.push(new Paragraph({ heading: HeadingLevel.HEADING_2, pageBreakBefore: idx === 0, children: [run(`${idx + 1}. ${f}`)] }));
  ch.push(new Paragraph({ spacing: { after: 120 }, keepNext: true, children: [run(`${g} · ${d} · ${lines.length}줄`, { size: 17 })] }));
  const paras = lines.map((l, i) => new Paragraph({
    spacing: { after: 0, line: 228 },
    indent: { left: 520, hanging: 520 },
    children: [
      new TextRun({ text: String(i + 1).padStart(NUMW, " ") + "  ", font: MONO, size: 14, color: "808080" }),
      new TextRun({ text: l.replace(/\t/g, "    ") || " ", font: MONO, size: 15, color: "000000" }),
    ],
  }));
  ch.push(new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [W], rows: [new TableRow({ children: [new TableCell({
    width: { size: W, type: WidthType.DXA }, borders, shading: { fill: "F2F2F2", type: ShadingType.CLEAR, color: "auto" },
    margins: { top: 80, bottom: 80, left: 120, right: 100 }, children: paras,
  })] })] }));
});

const doc = new Document({
  styles: {
    default: { document: { run: { font: FONT, size: 20, color: "000000" } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 32, bold: true, color: "000000" }, paragraph: { spacing: { before: 0, after: 200 }, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: MONO, size: 24, bold: true, color: "000000" }, paragraph: { spacing: { before: 360, after: 60 }, outlineLevel: 1, keepNext: true } },
    ],
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
    headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6", space: 4 } }, children: [run("방울토마토 스마트팜 소스 코드", { size: 16 })] })] }) },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ["- ", PageNumber.CURRENT, " -"], font: FONT, size: 18 })] })] }) },
    children: ch,
  }],
});
const out = path.join(ROOT, "방울토마토_스마트팜_소스코드.docx");
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(out, b); console.log("saved", out, b.length, "lines", total); });
